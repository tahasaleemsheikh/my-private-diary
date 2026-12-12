import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      // The sync server, with a fresh in-memory database for every test run.
      command: 'node server/src/index.ts',
      url: 'http://localhost:8787/api/v1/health',
      env: {
        PORT: '8787',
        DATA_DIR: ':memory:',
        SERVER_SECRET: 'e2e-secret-not-for-production',
        ADMIN_TOKEN: 'e2e-admin',
        ALLOWED_ORIGINS: 'http://localhost:4173',
      },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      // The built app; /api is forwarded to the sync server (see vite.config.ts).
      command: 'npx vite preview --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
  ],
});
