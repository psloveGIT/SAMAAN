import { existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiRoot = resolve(repoRoot, 'apps', 'api');
const args = process.argv.slice(2);
const force = args.includes('--force');

function collectTargets() {
  const envDir = process.env.PGLITE_DATA_DIR?.trim();
  if (envDir && envDir !== ':memory:') {
    const resolvedFromApi = resolve(apiRoot, envDir);
    const resolvedFromRoot = resolve(repoRoot, envDir);
    return Array.from(new Set([resolvedFromApi, resolvedFromRoot]));
  }
  return [resolve(apiRoot, '.pglite', 'samaan'), resolve(repoRoot, '.pglite', 'samaan')];
}

function isSafeTarget(targetPath) {
  const norm = targetPath.replace(/\\/g, '/').toLowerCase();
  if (targetPath === repoRoot || targetPath === apiRoot || dirname(targetPath) === targetPath) {
    return false;
  }
  return force || norm.includes('.pglite');
}

const candidates = collectTargets().filter((p) => existsSync(p));

if (candidates.length === 0) {
  console.log('[SAMAAN DB RESET] No local PGlite database directory found (already clean).');
  console.log('Run "pnpm dev:all" to initialize and seed a fresh local database.');
  process.exit(0);
}

for (const dir of candidates) {
  if (!isSafeTarget(dir)) {
    console.error(`[SAMAAN DB RESET] Refusing unsafe target path: ${dir}`);
    process.exit(1);
  }
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 250 });
    console.log(`[SAMAAN DB RESET] Removed local PGlite directory: ${dir}`);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      console.error(
        `[SAMAAN DB RESET] فایل‌های دیتابیس در مسیر ${dir} در حال استفاده هستند. ابتدا سرور را با Ctrl+C متوقف کنید و دوباره دستور pnpm db:reset را اجرا نمایید.`,
      );
      console.error(
        `[SAMAAN DB RESET] Database files are locked (${code}). Stop running "pnpm dev:all" / "pnpm dev:api" first and retry.`,
      );
    } else {
      console.error(`[SAMAAN DB RESET] Failed to remove ${dir}:`, err);
    }
    process.exit(1);
  }
}

console.log(
  '[SAMAAN DB RESET] Local database cleared. Run "pnpm dev:all" to re-create & seed cleanly.',
);
