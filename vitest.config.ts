import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      { test: { name: 'api', include: ['tests/api/**/*.test.ts'], globalSetup: 'tests/api/global-setup.ts', testTimeout: 20_000, hookTimeout: 30_000 } },
    ],
  },
});
