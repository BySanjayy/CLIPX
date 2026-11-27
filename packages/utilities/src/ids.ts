import { createHash, randomBytes, randomUUID } from 'node:crypto';

/** Request correlation id, e.g. "req_9f3a...". */
export function newRequestId(): string {
  return `req_${randomBytes(12).toString('hex')}`;
}

export function newUuid(): string {
  return randomUUID();
}

/** URL-safe random token (verification links, refresh tokens). 32 bytes by default. */
export function newOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** SHA-256 hex digest. Used to store token hashes, never raw tokens. */
export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/** Deterministic JSON (sorted keys) for request fingerprints. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(typeof value === 'bigint' ? value.toString() : value) ?? 'null';
  }
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}
