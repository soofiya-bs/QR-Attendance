import { defineConfig } from '@playwright/test';

// Runs against the app started by `npm start` (or `npm run dev`).
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 2, // the app itself runs on the same machine
  timeout: 90_000, // the longest journey includes several accessibility scans
  retries: process.env.CI ? 1 : 0,
  expect: { timeout: 8_000 },
  use: { baseURL: 'http://localhost:3000', trace: 'on-first-retry', screenshot: 'only-on-failure' },
});
