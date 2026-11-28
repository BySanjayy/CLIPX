import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * REQ-07.02: components use design tokens, never raw hex colours.
 * tokens.css is the only file allowed to define colour values.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOTS = [
  HERE,
  join(HERE, '../../../apps/web/components'),
  join(HERE, '../../../apps/web/app'),
];
const HEX = /#[0-9a-fA-F]{3,8}\b/;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory()
      ? files(join(dir, d.name))
      : /\.(tsx?|css)$/.test(d.name)
        ? [join(dir, d.name)]
        : [],
  );
}

describe('design tokens', () => {
  it('no raw hex colours outside tokens.css', () => {
    const offenders: string[] = [];
    for (const root of ROOTS) {
      for (const f of files(root)) {
        if (f.endsWith('tokens.css') || f.endsWith('.test.ts')) continue;
        readFileSync(f, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            // Skip comments; the root layout's browser themeColor meta is metadata, not styling.
            if (/^\s*(\/\/|\*|\/\*)/.test(line) || line.includes('themeColor')) return;
            if (HEX.test(line)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
          });
      }
    }
    expect(offenders).toEqual([]);
  });
});

// ───────────── WCAG 2.2 contrast of the token pairs components use (D-036 R-10) ─────────────

type Theme = 'light' | 'dark';
type Rgb = [number, number, number];
type Vars = Record<string, string>;

const CSS = readFileSync(join(HERE, 'tokens.css'), 'utf8');

/**
 * Collects the custom properties of every rule in tokens.css with its enclosing at-rules, so
 * a dark theme defined by [data-theme='dark'] and/or @media (prefers-color-scheme: dark) is
 * found either way.
 */
function themeBlocks(css: string): { theme: Theme | null; where: string; vars: Vars }[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { theme: Theme | null; where: string; vars: Vars }[] = [];
  const stack: string[] = [];
  let buf = '';
  for (const ch of src) {
    if (ch === '{') {
      stack.push(buf.trim());
      buf = '';
    } else if (ch === '}') {
      const vars: Vars = {};
      for (const m of buf.matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)) vars[m[1]!] = m[2]!.trim();
      const chain = stack.join(' » ');
      if (Object.keys(vars).length > 0 && !chain.includes('@theme')) {
        const sel = stack[stack.length - 1] ?? '';
        const darkMedia = stack.some((s) => /prefers-color-scheme\s*:\s*dark/.test(s));
        const darkAttr = /\[data-theme=['"]dark['"]\]/.test(sel);
        const light =
          !darkMedia &&
          (/\[data-theme=['"]light['"]\]/.test(sel) || /(^|,)\s*:root\s*(,|$)/.test(sel));
        out.push({
          theme: darkMedia || darkAttr ? 'dark' : light ? 'light' : null,
          where: chain,
          vars,
        });
      }
      stack.pop();
      buf = '';
    } else {
      buf += ch;
    }
  }
  return out;
}

const BLOCKS = themeBlocks(CSS);

function themeVars(theme: Theme): Vars {
  const blocks = BLOCKS.filter((b) => b.theme === theme);
  if (blocks.length === 0) throw new Error(`tokens.css defines no ${theme} theme block`);
  return blocks[0]!.vars;
}

function hexToRgb(value: string): Rgb {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  // Alpha, rgb(), color-mix() etc. would need compositing rules: fail loudly so the parser is
  // extended deliberately instead of a pair silently passing.
  if (!m) throw new Error(`Unsupported colour value "${value}" (extend the contrast parser)`);
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

/** Tailwind's literal white (text-white, bg-white), which some components use on fills. */
const LITERALS: Record<string, string> = { white: '#ffffff' };

function resolve(vars: Vars, name: string, seen: string[] = []): Rgb {
  if (name in LITERALS) return hexToRgb(LITERALS[name]!);
  const key = `--${name}`;
  const value = vars[key];
  if (value === undefined) throw new Error(`Token ${key} is not defined`);
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) {
    if (seen.includes(ref[1]!)) throw new Error(`Circular token ${ref[1]}`);
    return resolve(vars, ref[1]!.slice(2), [...seen, ref[1]!]);
  }
  return hexToRgb(value);
}

/** WCAG 2.2 relative luminance (sRGB). */
function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Source-over compositing of `top` at `alpha` on `under` (opacity and /80-style colours). */
const over = (top: Rgb, under: Rgb, alpha: number): Rgb =>
  top.map((c, i) => c * alpha + under[i]! * (1 - alpha)) as Rgb;

interface Pair {
  /** Foreground token (text, border or ring), without the leading "--". */
  fg: string;
  /** Background token the foreground sits on. */
  bg: string;
  /** 4.5 for text (WCAG 1.4.3), 3 for control boundaries and focus (1.4.11, 2.4.13). */
  min: 4.5 | 3;
  /** Where the pair is used. */
  use: string;
  /** Themes the pair can appear in (marketing pages are always light). Default: both. */
  themes?: Theme[];
  /** Foreground drawn with this alpha over bg (e.g. text-white/80). */
  fgAlpha?: number;
  /** The whole element at this opacity (hover:opacity-90) over the `behind` token. */
  opacity?: { alpha: number; behind: string };
}

const TEXT_ON_SURFACES = (fg: string, use: string, bgs: string[]): Pair[] =>
  bgs.map((bg) => ({ fg, bg, min: 4.5, use }));
const ALL_BGS = ['background', 'surface', 'surface-muted'];

/** Pairs the components render. Disabled controls are exempt (WCAG 1.4.3) and not listed. */
const PAIRS: Pair[] = [
  ...TEXT_ON_SURFACES(
    'text-primary',
    'text-fg: body text, Alert, gold Badge, hovered rows',
    ALL_BGS,
  ),
  ...TEXT_ON_SURFACES('text-secondary', 'text-fg-secondary: neutral Badge, table header', ALL_BGS),
  ...TEXT_ON_SURFACES('text-muted', 'text-fg-muted: hints, meta lines in hovered rows', ALL_BGS),
  ...TEXT_ON_SURFACES('primary-ink', 'text-primary-ink: links, link buttons, Alert links', ALL_BGS),
  ...TEXT_ON_SURFACES('danger', 'text-danger: Field errors, danger Badge (on surface)', [
    'background',
    'surface',
  ]),
  ...TEXT_ON_SURFACES('success', 'text-success: Badge (surface-muted), card labels', ALL_BGS),
  ...TEXT_ON_SURFACES('warning', 'text-warning: Badge (surface-muted)', ALL_BGS),
  ...TEXT_ON_SURFACES('information', 'text-info: Badge (surface-muted)', ALL_BGS),
  { fg: 'on-primary', bg: 'primary', min: 4.5, use: 'primary Button, primary link buttons' },
  { fg: 'on-primary', bg: 'primary-hover', min: 4.5, use: 'primary Button hover' },
  { fg: 'white', bg: 'danger-fill', min: 4.5, use: 'destructive Button, unread count bubble' },
  { fg: 'white', bg: 'danger-fill-hover', min: 4.5, use: 'destructive Button hover' },
  { fg: 'white', bg: 'forest', min: 4.5, use: 'dark Button, marketing CTA band' },
  ...['surface', 'background'].map((behind): Pair => ({
    fg: 'white',
    bg: 'forest',
    min: 4.5,
    use: `dark Button hover:opacity-90 over ${behind}`,
    opacity: { alpha: 0.9, behind },
  })),
  { fg: 'primary-ink', bg: 'primary-light', min: 4.5, use: 'campaign card initials avatar' },
  // Marketing pages are pinned to data-theme="light" ((marketing)/layout.tsx).
  {
    fg: 'forest',
    bg: 'white',
    min: 4.5,
    use: 'marketing CTA button (bg-white text-forest)',
    themes: ['light'],
  },
  {
    fg: 'forest',
    bg: 'primary-light',
    min: 4.5,
    use: 'marketing CTA button hover',
    themes: ['light'],
  },
  {
    fg: 'white',
    bg: 'forest',
    min: 4.5,
    use: 'marketing CTA band body (text-white/80)',
    themes: ['light'],
    fgAlpha: 0.8,
  },
  // Non-text: control boundaries, state indicators and the focus outline (2 px, offset 2 px,
  // so it is drawn over whatever surrounds the control).
  ...ALL_BGS.map((bg): Pair => ({
    fg: 'border-control',
    bg,
    min: 3,
    use: 'Input/Select/Textarea, secondary Button, Switch track',
  })),
  ...ALL_BGS.map((bg): Pair => ({ fg: 'focus-ring', bg, min: 3, use: ':focus-visible outline' })),
  ...['background', 'surface'].map((bg): Pair => ({
    fg: 'danger',
    bg,
    min: 3,
    use: 'aria-invalid input border, danger Badge outline',
  })),
  ...['background', 'surface'].map((bg): Pair => ({
    fg: 'primary',
    bg,
    min: 3,
    use: 'checked Switch, selected card border, active tab, unread dot',
  })),
  ...ALL_BGS.map((bg): Pair => ({
    fg: 'primary-ink',
    bg,
    min: 3,
    use: 'selected filter chip border',
  })),
];

/**
 * Pairs that would fail and are therefore not rendered. The light values are MS §7 exact and
 * are not changed; components avoid the combination instead. `forbid` lists class pairs that
 * must not appear on one line of any component source.
 */
const NOT_USED: (Omit<Pair, 'use'> & { why: string; forbid?: [RegExp, RegExp] })[] = [
  {
    fg: 'danger',
    bg: 'surface-muted',
    min: 4.5,
    why: '4.41:1 light (MS §7 exact) / 4.21:1 dark: the danger Badge uses bg-surface instead',
    forbid: [/\bbg-surface-muted\b/, /\btext-danger\b/],
  },
  {
    fg: 'primary',
    bg: 'surface-muted',
    min: 3,
    why: '2.89:1 dark: no state relies on --primary against a muted fill (the current builder step also has a muted fill, bold text and aria-current; its ring sits on the surface)',
  },
  {
    fg: 'forest',
    bg: 'primary-light',
    min: 4.5,
    themes: ['dark'],
    why: '1.18:1 dark: text-forest is used only on marketing pages, which are always light',
    forbid: [/./, /\btext-forest\b/],
  },
];

function ratioOf(theme: Theme, p: Omit<Pair, 'use'>): number {
  const vars = themeVars(theme);
  let fg = resolve(vars, p.fg);
  let bg = resolve(vars, p.bg);
  if (p.fgAlpha !== undefined) fg = over(fg, bg, p.fgAlpha);
  if (p.opacity) {
    const behind = resolve(vars, p.opacity.behind);
    fg = over(fg, behind, p.opacity.alpha);
    bg = over(bg, behind, p.opacity.alpha);
  }
  return contrast(fg, bg);
}

const THEMES: Theme[] = ['light', 'dark'];

describe('token contrast (WCAG 2.2 AA)', () => {
  it('parses one light and at least one dark theme with the same tokens', () => {
    const light = themeVars('light');
    const darks = BLOCKS.filter((b) => b.theme === 'dark');
    expect(darks.length).toBeGreaterThan(0);
    for (const d of darks) {
      expect(Object.keys(d.vars).sort()).toEqual(Object.keys(light).sort());
      // A media-query dark theme and a [data-theme='dark'] one must resolve to the same values.
      expect(d.vars).toEqual(darks[0]!.vars);
    }
  });

  it('computes the WCAG reference ratios', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast([255, 255, 255], [255, 255, 255])).toBe(1);
  });

  it('every pair the components use meets its minimum in both themes', () => {
    const failures: string[] = [];
    for (const p of PAIRS) {
      for (const theme of p.themes ?? THEMES) {
        const r = ratioOf(theme, p);
        if (r < p.min)
          failures.push(
            `${theme}: --${p.fg} on --${p.bg} ${r.toFixed(2)}:1 < ${p.min}:1 (${p.use})`,
          );
      }
    }
    expect(failures).toEqual([]);
  });

  it('pairs documented as not used really fail, and no component renders them', () => {
    const sources = ROOTS.flatMap((root) => files(root)).filter(
      (f) => !f.endsWith('.test.ts') && !f.endsWith('.stories.tsx') && !f.endsWith('.css'),
    );
    const offenders: string[] = [];
    for (const p of NOT_USED) {
      // If a pair starts passing, it no longer needs to be avoided: move it to PAIRS.
      const worst = Math.min(...(p.themes ?? THEMES).map((t) => ratioOf(t, p)));
      expect(worst, `--${p.fg} on --${p.bg}: ${p.why}`).toBeLessThan(p.min);
      if (!p.forbid) continue;
      const [a, b] = p.forbid;
      for (const f of sources) {
        // text-forest is allowed on the (always light) marketing pages only.
        if (b.source.includes('text-forest') && /[\\/]marketing[\\/]/.test(f)) continue;
        readFileSync(f, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
            if (a.test(line) && b.test(line)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
          });
      }
    }
    expect(offenders).toEqual([]);
  });
});
