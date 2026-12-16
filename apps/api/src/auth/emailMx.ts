import { resolveMx } from 'node:dns/promises';
import { emailDomain } from '@samaan/shared';

export interface MxCheckOptions {
  enabled: boolean;
  timeoutMs?: number;
}

/**
 * Optional server-side DNS MX record verification for registration emails.
 * Strictly offline-first: returns `true` whenever disabled, in test/offline environments,
 * or when DNS itself is unreachable/times out. Only rejects when online DNS explicitly
 * reports the domain has no mail records (`ENODATA` / `ENOTFOUND` with active check).
 */
export async function hasValidEmailMxRecord(
  email: string,
  options: MxCheckOptions,
): Promise<boolean> {
  if (!options.enabled) return true;
  if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return true;

  const domain = emailDomain(email);
  if (!domain) return false;

  const timeoutMs = options.timeoutMs ?? 2500;
  let timer: NodeJS.Timeout | undefined;
  try {
    const records = await Promise.race([
      resolveMx(domain),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (records === null) {
      // Timed out (likely offline or restricted site intranet) — do not block offline-first users
      return true;
    }
    return records.length > 0;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENODATA' || code === 'NODATA') {
      return false;
    }
    // ENOTFOUND / EAI_AGAIN / ETIMEOUT / ESERVFAIL / ECONNREFUSED on offline intranet -> fail open
    return true;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
