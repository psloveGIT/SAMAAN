import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkgUrl = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter((dep) => !dep.startsWith('@samaan/'));

await build({
  entryPoints: ['src/server.ts'],
  outfile: 'dist/server.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external,
});

console.log('[samaan-api] Built dist/server.js successfully.');
