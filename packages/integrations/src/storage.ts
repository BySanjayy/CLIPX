import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

/**
 * File storage behind a replaceable interface (D-025). The local adapter keeps bytes
 * under a private directory; nothing is publicly served. Production uploads stay
 * disabled (config gate) until durable storage, access control and malware scanning exist.
 */
export interface StoredObject {
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

export interface StorageAdapter {
  readonly kind: 'local';
  put(bytes: Buffer, purpose: string): Promise<StoredObject>;
  get(storageKey: string): Promise<Buffer>;
}

export function localStorageAdapter(rootDir: string): StorageAdapter {
  const root = resolve(rootDir);
  const pathFor = (key: string) => {
    const p = resolve(join(root, key));
    // Keys are generated server-side; still refuse anything escaping the root.
    if (!p.startsWith(root + sep)) throw new Error('invalid storage key');
    return p;
  };
  return {
    kind: 'local',
    async put(bytes, purpose) {
      const safePurpose = purpose.replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'misc';
      const storageKey = `${safePurpose}/${randomUUID()}`;
      const p = pathFor(storageKey);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, bytes, { flag: 'wx' });
      return {
        storageKey,
        sizeBytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      };
    },
    async get(storageKey) {
      const p = pathFor(storageKey);
      if (!existsSync(p)) throw new Error('not found');
      return readFileSync(p);
    },
  };
}

/** Malware scanning (D-025): unknown/unavailable/pending/failed is never treated as clean. */
export type ScanResult = 'pending' | 'clean' | 'rejected';

export interface MalwareScanner {
  readonly kind: 'none' | 'dev-autoclean';
  scan(bytes: Buffer): Promise<{ result: ScanResult; detail: string }>;
}

/** No scanner configured: files stay pending and are never served. */
export const noScanner: MalwareScanner = {
  kind: 'none',
  async scan() {
    return { result: 'pending', detail: 'no malware scanner configured' };
  },
};

/** Local/test only (UPLOADS_DEV_SCAN_AUTOCLEAN): marks files clean WITHOUT scanning, labelled as such. */
export const devAutocleanScanner: MalwareScanner = {
  kind: 'dev-autoclean',
  async scan() {
    return { result: 'clean', detail: 'DEV STUB: not actually scanned (local/test only)' };
  },
};

/** Allowed upload types by magic bytes (MS §45: check the actual file signature, not the name). */
export const ALLOWED_SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  {
    mime: 'image/png',
    ext: 'png',
    test: (b) =>
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/webp',
    ext: 'webp',
    test: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  {
    mime: 'application/pdf',
    ext: 'pdf',
    test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  },
  { mime: 'video/mp4', ext: 'mp4', test: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' },
];

export function sniffMime(bytes: Buffer): string | null {
  return ALLOWED_SIGNATURES.find((s) => s.test(bytes))?.mime ?? null;
}

/** Keep a displayable original name only: no paths, control characters or odd symbols. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'file').slice(0, 200);
}
