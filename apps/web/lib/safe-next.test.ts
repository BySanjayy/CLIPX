import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-next';

const O = 'http://localhost:3000';

describe('safeNext (open-redirect guard)', () => {
  it('keeps same-origin paths with query and hash', () => {
    expect(safeNext('/creator/settings', O)).toBe('/creator/settings');
    expect(safeNext('/invite/abc?x=1#y', O)).toBe('/invite/abc?x=1#y');
  });
  it.each([
    null,
    '',
    'https://evil.example/',
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/%09/evil.example'.replace('%09', '\t'),
    'javascript:alert(1)',
    'evil.example',
  ])('rejects %j', (bad) => {
    expect(safeNext(bad, O)).toBeNull();
  });
});
