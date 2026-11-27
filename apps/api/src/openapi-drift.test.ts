import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Drift check between the Express routes and docs/OPENAPI.yaml (no database, no app boot).
 *
 * Routes are extracted statically from the TypeScript sources: app.ts mounts
 * (`v1.use('/prefix', someRoutes(ctx))`), the `export function someRoutes` bodies, nested
 * routers (`const me = Router(); r.use('/me', me)`), and paths built from template literals
 * (or `r[method](...)` calls) whose values come from `for (const x of [...])` arrays or from
 * string arguments of a local helper (`const gated = (method, path) => r[method](`/:id/${path}`)`),
 * evaluated per call so arguments passed together stay together. Anything the extractor cannot
 * resolve fails the test, so a new routing pattern is noticed instead of skipped.
 *
 * Documented operations are those in docs/OPENAPI.yaml not marked `x-clipx-implemented: false`.
 */

const SRC = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SRC, '../../..');
const OPENAPI_FILE = join(REPO_ROOT, 'docs/OPENAPI.yaml');
const API_BASE = '/api/v1';
const ROUTE_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const UNSUPPORTED_ROUTER_METHODS = new Set(['all', 'route']);
const OPENAPI_METHODS = ['get', 'put', 'post', 'delete', 'patch', 'options', 'head', 'trace'];

interface Route {
  method: string;
  path: string;
  where: string;
}

// ───────────── YAML (js-yaml is not a dependency of @clipx/api; use the workspace copy) ─────────────

function loadYaml(text: string): unknown {
  const store = join(REPO_ROOT, 'node_modules/.pnpm');
  const candidates = readdirSync(store)
    .filter((d) => /^js-yaml@\d+\.\d+\.\d+$/.test(d))
    .sort((a, b) => compareVersions(b.slice(8), a.slice(8)));
  const dir = candidates[0];
  if (!dir) throw new Error(`js-yaml not found in ${store}; run pnpm install`);
  const requireFromHere = createRequire(import.meta.url);
  const yaml = requireFromHere(join(store, dir, 'node_modules/js-yaml')) as {
    load(input: string): unknown;
  };
  return yaml.load(text);
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// ───────────── static route extraction ─────────────

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listSources(p));
    else if (entry.name.endsWith('.ts') && !/\.(test|d)\.ts$/.test(entry.name)) out.push(p);
  }
  return out;
}

/** Source location relative to apps/api/src, with forward slashes on every OS. */
function location(node: ts.Node): string {
  const sf = node.getSourceFile();
  const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
  return `${relative(SRC, sf.fileName).split(sep).join('/')}:${line + 1}`;
}

function walk(node: ts.Node, visit: (n: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function fail(node: ts.Node, message: string): Error {
  return new Error(`${message}: \`${node.getText()}\` (${location(node)})`);
}

function unwrap(e: ts.Expression): ts.Expression {
  while (
    ts.isAsExpression(e) ||
    ts.isParenthesizedExpression(e) ||
    ts.isSatisfiesExpression(e) ||
    ts.isTypeAssertionExpression(e)
  ) {
    e = e.expression;
  }
  return e;
}

/** Variable bindings (name -> value) for one way a route registration can run. */
type Env = ReadonlyMap<string, string>;

function identifiersIn(node: ts.Node): Set<string> {
  const names = new Set<string>();
  walk(node, (n) => {
    if (ts.isIdentifier(n)) names.add(n.text);
  });
  return names;
}

/** `const NAME = <init>` visible from the identifier (block or module scope). */
function constInitializer(id: ts.Identifier): ts.Expression | undefined {
  for (let n: ts.Node | undefined = id.parent; n; n = n.parent) {
    if (!ts.isBlock(n) && !ts.isSourceFile(n)) continue;
    for (const st of n.statements) {
      if (!ts.isVariableStatement(st) || !(st.declarationList.flags & ts.NodeFlags.Const)) continue;
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === id.text && d.initializer)
          return d.initializer;
      }
    }
  }
  return undefined;
}

/** Every string value an expression can take under `env`, or an error when that is not statically known. */
function evalStrings(expr: ts.Expression, env: Env): string[] {
  const e = unwrap(expr);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text];
  if (ts.isTemplateExpression(e)) {
    let acc = [e.head.text];
    for (const span of e.templateSpans) {
      const values = evalStrings(span.expression, env);
      acc = acc.flatMap((prefix) => values.map((v) => prefix + v + span.literal.text));
    }
    return acc;
  }
  if (ts.isIdentifier(e)) {
    const bound = env.get(e.text);
    if (bound !== undefined) return [bound];
    const init = constInitializer(e);
    if (init) return evalStrings(init, env);
  }
  throw fail(e, 'cannot statically resolve route path');
}

/**
 * The bindings under which a route registration runs: one per iteration of an enclosing
 * `for (const x of [...])` and one per call of an enclosing local helper
 * (`const helper = (method, path) => r[method](path, ...)`), so arguments passed together stay
 * together. Only `needed` names are bound; the walk stops at `scope` (the router function body).
 */
function contexts(node: ts.Node, needed: Set<string>, scope: ts.Node): Env[] {
  let envs: Map<string, string>[] = [new Map()];
  const want = new Set(needed);
  for (let n: ts.Node | undefined = node.parent; n && n !== scope && want.size; n = n.parent) {
    if (ts.isForOfStatement(n) && ts.isVariableDeclarationList(n.initializer)) {
      for (const d of n.initializer.declarations) {
        if (!ts.isIdentifier(d.name) || !want.has(d.name.text)) continue;
        const name = d.name.text;
        const array = unwrap(n.expression);
        if (!ts.isArrayLiteralExpression(array)) {
          throw fail(n.expression, 'route registered in a for-of over a non-literal array');
        }
        const values = array.elements.flatMap((el) => evalStrings(el, new Map()));
        envs = envs.flatMap((env) => values.map((v) => new Map(env).set(name, v)));
        want.delete(name);
      }
    } else if (ts.isFunctionLike(n)) {
      const params = n.parameters
        .map((prm, index) => ({ index, name: ts.isIdentifier(prm.name) ? prm.name.text : '' }))
        .filter((prm) => want.has(prm.name));
      if (params.length === 0) continue;
      const holder = n.parent;
      if (!holder || !ts.isVariableDeclaration(holder) || !ts.isIdentifier(holder.name)) {
        throw fail(n, 'route depends on a parameter of an unnamed function');
      }
      const helper = holder.name.text;
      const bound: Map<string, string>[] = [];
      walk(scope, (c) => {
        if (!ts.isCallExpression(c) || !ts.isIdentifier(c.expression)) return;
        if (c.expression.text !== helper) return;
        const args = params.map((prm) => {
          const arg = c.arguments[prm.index];
          if (!arg) throw fail(c, `${helper} called without argument ${prm.index + 1}`);
          return arg;
        });
        const argNames = new Set(args.flatMap((a) => [...identifiersIn(a)]));
        for (const outer of contexts(c, argNames, scope)) {
          let combos: Map<string, string>[] = [new Map()];
          params.forEach((prm, k) => {
            const values = evalStrings(args[k]!, outer);
            combos = combos.flatMap((m) => values.map((v) => new Map(m).set(prm.name, v)));
          });
          bound.push(...combos);
        }
      });
      if (bound.length === 0) throw fail(n, `route helper ${helper} is never called`);
      envs = envs.flatMap((env) => bound.map((b) => new Map([...env, ...b])));
      for (const prm of params) want.delete(prm.name);
    }
  }
  return envs;
}

function isRouterFactory(e: ts.Expression | undefined): boolean {
  if (!e || !ts.isCallExpression(e)) return false;
  const callee = e.expression;
  return (
    (ts.isIdentifier(callee) && (callee.text === 'Router' || callee.text === 'express')) ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === 'Router')
  );
}

function joinPath(a: string, b: string): string {
  const p = `${a}/${b}`.replace(/\/+/g, '/');
  return p.length > 1 ? p.replace(/\/$/, '') : p;
}

class RouteExtractor {
  private readonly functions = new Map<string, ts.FunctionDeclaration[]>();

  constructor(files: string[]) {
    for (const file of files) {
      const sf = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      for (const st of sf.statements) {
        if (ts.isFunctionDeclaration(st) && st.name && st.body) {
          const list = this.functions.get(st.name.text) ?? [];
          list.push(st);
          this.functions.set(st.name.text, list);
        }
      }
    }
  }

  /** The router-building function a mount like `fooRoutes(ctx)` refers to, if any. */
  private routerFunction(call: ts.CallExpression): ts.FunctionDeclaration | undefined {
    if (!ts.isIdentifier(call.expression)) return undefined;
    const matches = (this.functions.get(call.expression.text) ?? []).filter((fn) => {
      let creates = false;
      walk(fn.body!, (n) => {
        if (ts.isVariableDeclaration(n) && isRouterFactory(n.initializer)) creates = true;
      });
      return creates;
    });
    if (matches.length > 1) throw fail(call, 'ambiguous router function name');
    return matches[0];
  }

  extract(fn: ts.FunctionDeclaration, prefix: string, stack: string[] = []): Route[] {
    const name = fn.name!.text;
    if (stack.includes(name)) throw fail(fn, 'recursive router mount');
    const body = fn.body!;
    const routers = new Map<string, string | null>();
    walk(body, (n) => {
      if (
        ts.isVariableDeclaration(n) &&
        ts.isIdentifier(n.name) &&
        isRouterFactory(n.initializer)
      ) {
        routers.set(n.name.text, null);
      }
    });
    const returned = body.statements
      .filter(ts.isReturnStatement)
      .map((s) => s.expression)
      .find((e): e is ts.Identifier => !!e && ts.isIdentifier(e) && routers.has(e.text));
    if (!returned) throw fail(fn, `${name} does not return a router it creates`);
    routers.set(returned.text, prefix);

    const subRouters: { parent: string; path: string; child: string }[] = [];
    const subFunctions: { parent: string; path: string; call: ts.CallExpression }[] = [];
    const calls: { router: string; method: string | ts.Expression; call: ts.CallExpression }[] = [];
    walk(body, (n) => {
      if (!ts.isCallExpression(n)) return;
      const callee = n.expression;
      if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return;
      const target = callee.expression;
      if (!ts.isIdentifier(target) || !routers.has(target.text)) return;
      if (ts.isElementAccessExpression(callee)) {
        // r[method](path, ...): the method is resolved per binding below.
        if (n.arguments.length >= 2) {
          calls.push({ router: target.text, method: callee.argumentExpression, call: n });
        }
        return;
      }
      const method = callee.name.text;
      if (UNSUPPORTED_ROUTER_METHODS.has(method))
        throw fail(n, `unsupported router method .${method}()`);
      if (method === 'use') {
        const [first, ...rest] = n.arguments;
        if (!first) return;
        const firstExpr = unwrap(first);
        const hasPath =
          ts.isStringLiteral(firstExpr) || ts.isNoSubstitutionTemplateLiteral(firstExpr);
        const path = hasPath ? firstExpr.text : '';
        for (const arg of hasPath ? rest : n.arguments) {
          const a = unwrap(arg);
          if (ts.isIdentifier(a) && routers.has(a.text)) {
            subRouters.push({ parent: target.text, path, child: a.text });
          } else if (ts.isCallExpression(a) && this.routerFunction(a)) {
            subFunctions.push({ parent: target.text, path, call: a });
          }
        }
        return;
      }
      // `app.get('setting')` (one argument) reads an Express setting; routes have a handler.
      if (ROUTE_METHODS.has(method) && n.arguments.length >= 2) {
        calls.push({ router: target.text, method, call: n });
      }
    });

    for (let changed = true; changed;) {
      changed = false;
      for (const s of subRouters) {
        const parentPrefix = routers.get(s.parent);
        if (parentPrefix != null && routers.get(s.child) == null) {
          routers.set(s.child, joinPath(parentPrefix, s.path));
          changed = true;
        }
      }
    }

    const routes: Route[] = [];
    for (const { router, method, call } of calls) {
      const routerPrefix = routers.get(router);
      if (routerPrefix == null) throw fail(call, `router ${router} is never mounted`);
      const pathExpr = call.arguments[0]!;
      const needed = identifiersIn(pathExpr);
      if (typeof method !== 'string') for (const x of identifiersIn(method)) needed.add(x);
      for (const env of contexts(call, needed, body)) {
        const methods = typeof method === 'string' ? [method] : evalStrings(method, env);
        for (const m of methods) {
          if (!ROUTE_METHODS.has(m)) throw fail(call, `unsupported computed router method ${m}`);
          for (const raw of evalStrings(pathExpr, env)) {
            if (/[*?()[\]{}]/.test(raw)) throw fail(call, `unsupported path syntax in ${raw}`);
            routes.push({
              method: m.toUpperCase(),
              path: joinPath(routerPrefix, raw).replace(/:([A-Za-z0-9_]+)/g, '{$1}'),
              where: location(call),
            });
          }
        }
      }
    }
    for (const s of subFunctions) {
      const parentPrefix = routers.get(s.parent);
      if (parentPrefix == null) throw fail(s.call, `router ${s.parent} is never mounted`);
      const target = this.routerFunction(s.call)!;
      routes.push(...this.extract(target, joinPath(parentPrefix, s.path), [...stack, name]));
    }
    return routes;
  }
}

function implementedRoutes(): Route[] {
  const extractor = new RouteExtractor(listSources(SRC));
  const appFile = join(SRC, 'app.ts');
  const app = ts.createSourceFile(
    appFile,
    readFileSync(appFile, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const createApp = app.statements.find(
    (s): s is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(s) && s.name?.text === 'createApp' && !!s.body,
  );
  if (!createApp) throw new Error('createApp not found in app.ts');
  const routes = extractor.extract(createApp, '');
  for (const r of routes) {
    if (r.path !== API_BASE && !r.path.startsWith(`${API_BASE}/`)) {
      throw new Error(`route outside ${API_BASE}: ${r.method} ${r.path} (${r.where})`);
    }
    r.path = r.path.slice(API_BASE.length) || '/';
  }
  return routes;
}

// ───────────── documented operations ─────────────

interface Documented {
  implemented: Set<string>;
  notImplemented: Set<string>;
}

function documentedOperations(): Documented {
  const spec = loadYaml(readFileSync(OPENAPI_FILE, 'utf8')) as {
    paths?: Record<string, Record<string, unknown>>;
  };
  const implemented = new Set<string>();
  const notImplemented = new Set<string>();
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const method of OPENAPI_METHODS) {
      const op = item[method] as Record<string, unknown> | undefined;
      if (!op) continue;
      const key = `${method.toUpperCase()} ${path}`;
      if (op['x-clipx-implemented'] === false) notImplemented.add(key);
      else implemented.add(key);
    }
  }
  return { implemented, notImplemented };
}

// ───────────── tests ─────────────

describe('docs/OPENAPI.yaml matches the implemented routes', () => {
  const routes = implementedRoutes();
  const codeKeys = new Map<string, string[]>();
  for (const r of routes) {
    const key = `${r.method} ${r.path}`;
    codeKeys.set(key, [...(codeKeys.get(key) ?? []), r.where]);
  }
  const docs = documentedOperations();

  it('extracts the route table statically', () => {
    expect(routes.length).toBeGreaterThan(100);
    expect(codeKeys.has('GET /health/live')).toBe(true);
    expect(codeKeys.has('POST /campaigns/{id}/publish')).toBe(true); // helper + template literal
    expect(codeKeys.has('POST /admin/campaigns/{id}/reinstate')).toBe(true); // for-of array
    expect(codeKeys.has('GET /campaigns/{id}/budget-history')).toBe(true); // r[method] helper
    expect(codeKeys.has('POST /campaigns/{id}/topups/order')).toBe(true); // helper in for-of
    expect(codeKeys.has('GET /campaigns/{id}/topups/order')).toBe(false); // bindings stay paired
    expect(codeKeys.has('GET /creators/me/dashboard')).toBe(true); // nested router
  });

  it('registers each method + path once (a later duplicate would be unreachable)', () => {
    const duplicates = [...codeKeys]
      .filter(([, where]) => where.length > 1)
      .map(([key, where]) => `${key} (${where.join(', ')})`);
    expect(duplicates, `Routes registered more than once:\n${duplicates.join('\n')}`).toEqual([]);
  });

  it('documents every implemented route', () => {
    const missing = [...codeKeys]
      .filter(([key]) => !docs.implemented.has(key))
      .map(([key, where]) =>
        docs.notImplemented.has(key)
          ? `${key} (${where.join(', ')}) is marked x-clipx-implemented: false`
          : `${key} (${where.join(', ')})`,
      )
      .sort();
    expect(missing, `Routes missing from docs/OPENAPI.yaml:\n${missing.join('\n')}`).toEqual([]);
  });

  it('implements every documented operation not marked x-clipx-implemented: false', () => {
    const extra = [...docs.implemented].filter((key) => !codeKeys.has(key)).sort();
    expect(
      extra,
      `Operations in docs/OPENAPI.yaml without a route (implement them or mark them x-clipx-implemented: false):\n${extra.join('\n')}`,
    ).toEqual([]);
  });
});
