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
