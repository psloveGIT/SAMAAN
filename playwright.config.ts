import { defineConfig, devices } from '@playwright/test';

const channel = process.env.PW_CHANNEL ?? (process.env.CI ? undefined : 'msedge');
const isCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: isCi ? 2 : 3,
  timeout: 45_000,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: isCi ? 'on-first-retry' : 'off',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        ...(channel && channel !== 'chromium' ? { channel } : {}),
      },
    },
  ],
  webServer: {
    command:
      'pnpm --filter @samaan/web build && pnpm --filter @samaan/web preview --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !isCi,
    timeout: 180000,
    env: {
      VITE_BASE: '/',
      VITE_DEMO_MODE: 'true',
    },
  },
});
