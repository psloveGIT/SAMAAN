import { z } from 'zod';

export const UuidSchema = z.string().uuid();
export type Uuid = z.infer<typeof UuidSchema>;

let lastUuidMs = -1;
let lastUuidSeq = 0;

/**
 * Generates an RFC 9562 UUIDv7 using 48-bit Unix epoch milliseconds,
 * a monotonic 12-bit sub-millisecond counter (Section 6.2), and Web Crypto
 * randomness so consecutive calls within the same millisecond sort ascending.
 */
export function uuidv7(nowMs: number = Date.now()): Uuid {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  const safeMs = Math.max(0, Math.floor(nowMs));
  let tsMs = safeMs;
  let seq: number;
  if (safeMs <= lastUuidMs) {
    lastUuidSeq += 1;
    if (lastUuidSeq > 0x0fff) {
      lastUuidMs += 1;
      lastUuidSeq = 0;
    }
    tsMs = lastUuidMs;
    seq = lastUuidSeq;
  } else {
    lastUuidMs = safeMs;
    seq = (((bytes[6] ?? 0) & 0x0f) << 8) | (bytes[7] ?? 0);
    // Keep upper bits conservative so burst calls stay well below 0x0fff
    seq &= 0x07ff;
    lastUuidSeq = seq;
  }

  const ts = BigInt(tsMs);
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // Version 7 (0111xxxx) + 12-bit monotonic rand_a counter
  bytes[6] = 0x70 | ((seq >> 8) & 0x0f);
  bytes[7] = seq & 0xff;
  // Variant RFC 4122 / 9562 (10xxxxxx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
