import { describe, expect, it } from 'vitest';
import { newOpaqueToken, newRequestId, sha256Hex, stableStringify } from './ids';

describe('ids', () => {
  it('creates prefixed request ids', () => {
    expect(newRequestId()).toMatch(/^req_[0-9a-f]{24}$/);
  });
  it('creates unique url-safe tokens', () => {
    const a = newOpaqueToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(newOpaqueToken());
  });
  it('hashes deterministically', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
  it('stringifies with sorted keys, so key order does not change fingerprints', () => {
    expect(stableStringify({ b: 1, a: { d: [1, 2], c: 'x' } })).toBe(
      '{"a":{"c":"x","d":[1,2]},"b":1}',
    );
    expect(stableStringify({ a: 1, b: 2 })).toBe(stableStringify({ b: 2, a: 1 }));
    expect(stableStringify({ a: undefined, n: 10n })).toBe('{"n":"10"}');
  });
});
