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
const apiTarget = process.env.VITE_API_TARGET?.trim() || 'http://127.0.0.1:3000';

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/.pglite/**', '**/apps/api/.pglite/**'],
    },
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        secure: false,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
