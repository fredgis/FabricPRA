import { defineConfig } from '@playwright/test';

const origin = process.env.PRA_DEMO_ORIGIN;
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 35000,
  expect: { timeout: 8000 },
  workers: 2,
  use: {
    baseURL: origin || 'http://127.0.0.1:60126',
    viewport: { width: 1560, height: 930 },
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  },
  webServer: origin
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --port 60126 --strictPort',
        url: 'http://127.0.0.1:60126',
        reuseExistingServer: false,
      },
});
