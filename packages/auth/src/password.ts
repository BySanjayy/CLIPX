import { hash, verify } from '@node-rs/argon2';

/**
 * Argon2id (MS §11). Parameters follow the OWASP Password Storage Cheat Sheet
 * baseline (m=19 MiB, t=2, p=1). The PHC string stores the parameters, so they
 * can be raised later without breaking existing hashes.
 */
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;

export async function hashPassword(password: string): Promise<string> {
  // algorithm 2 = Argon2id in @node-rs/argon2
  return hash(password, { ...OPTIONS, algorithm: 2 });
}

export async function verifyPassword(phcHash: string, password: string): Promise<boolean> {
  try {
    return await verify(phcHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;
/**
 * Run a verification against a throwaway hash so "unknown email" takes about as
 * long as "wrong password" (reduces account enumeration by timing, MS §31).
 */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('clipx-dummy-password-for-timing');
  await verifyPassword(await dummyHash, password);
}
