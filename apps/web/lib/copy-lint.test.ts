import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Acceptance criterion 23 / D-022: simulated funding must never be described with custody
 * language, and the product must not imply escrow or fund segregation it does not have.
 * Scans user-facing source (web app + API + worker email templates). Tests and docs excluded.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOTS = [
  join(HERE, '..', 'app'),
  join(HERE, '..', 'components'),
  join(HERE, '..', 'lib'),
  join(HERE, '..', '..', 'api', 'src'),
  join(HERE, '..', '..', 'worker', 'src'),
  join(HERE, '..', '..', '..', 'packages', 'ui', 'src'),
  join(HERE, '..', '..', '..', 'packages', 'contracts', 'src'),
];
const BANNED = [/\bescrow/i, /\bheld funds\b/i, /\bsegregated funds?\b/i, /\bfunds (are )?held\b/i];

function files(dir: string): string[] {
  let out: string[] = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out = out.concat(files(p));
    else if (/\.(tsx?|css)$/.test(d.name) && !/\.test\.tsx?$/.test(d.name)) out.push(p);
  }
  return out;
}

describe('copy lint (D-022)', () => {
  it('has no escrow / held funds / segregated funds wording in product source', () => {
    const hits: string[] = [];
    for (const root of ROOTS)
      for (const f of files(root))
        readFileSync(f, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            // Comments documenting the rule itself are allowed.
            if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
            if (BANNED.some((b) => b.test(line))) hits.push(`${f}:${i + 1}: ${line.trim()}`);
          });
    expect(hits).toEqual([]);
  });
});
