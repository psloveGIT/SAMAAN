import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, encodedHash: string): Promise<boolean>;
}

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const SALT_BYTES = 16;

function deriveKey(
  password: string,
  salt: Buffer,
  keylen: number,
  n: number,
  r: number,
  p: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, { N: n, r, p, maxmem: SCRYPT_MAXMEM }, (err, derived) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derived);
    });
  });
}

/**
 * Node.js built-in `crypto.scrypt` password hasher (zero native C++ build traps on
 * Windows Node v26). Implements the pluggable `PasswordHasher` interface so Argon2id
 * can be swapped in transparently for Linux production if desired (docs/02).
 */
export const scryptHasher: PasswordHasher = {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const derived = await deriveKey(password, salt, SCRYPT_KEYLEN, SCRYPT_N, SCRYPT_R, SCRYPT_P);
    return `scrypt$1$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
  },

  async verify(password: string, encodedHash: string): Promise<boolean> {
    const parts = encodedHash.split('$');
    if (parts.length !== 7 || parts[0] !== 'scrypt' || parts[1] !== '1') {
      return false;
    }

    const n = Number.parseInt(parts[2] ?? '', 10);
    const r = Number.parseInt(parts[3] ?? '', 10);
    const p = Number.parseInt(parts[4] ?? '', 10);
    const saltB64 = parts[5] ?? '';
    const expectedB64 = parts[6] ?? '';

    if (
      !Number.isFinite(n) ||
      !Number.isFinite(r) ||
      !Number.isFinite(p) ||
      n < 1024 ||
      r < 1 ||
      p < 1 ||
      saltB64.length === 0 ||
      expectedB64.length === 0
    ) {
      return false;
    }

    try {
      const salt = Buffer.from(saltB64, 'base64');
      const expected = Buffer.from(expectedB64, 'base64');
      if (salt.length === 0 || expected.length === 0) {
        return false;
      }
      const actual = await deriveKey(password, salt, expected.length, n, r, p);
      if (actual.length !== expected.length) {
        return false;
      }
      return timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  },
};
