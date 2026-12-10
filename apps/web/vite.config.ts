import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function resolveBasePath(): string {
  const raw = process.env.VITE_BASE;
  if (raw === undefined) {
    return process.env.GITHUB_ACTIONS ? '/SAMAAN/' : '/';
  }
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, '');
  return trimmed.length > 0 ? `/${trimmed}/` : '/';
}

const base = resolveBasePath();

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
