import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests', testMatch: '*.spec.mjs', timeout: 30_000,
  use: { baseURL: 'http://localhost:4173', viewport: { width: 1280, height: 860 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  webServer: { command: 'node scripts/serve.mjs', url: 'http://localhost:4173', env: { GEMINI_API_KEY: '', OPENROUTER_API_KEY: '' }, reuseExistingServer: false },
});
