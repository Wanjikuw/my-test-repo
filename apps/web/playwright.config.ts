import { defineConfig, devices } from '@playwright/test';

const CI = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  ...(CI ? { workers: 2 } : {}),
  reporter: CI ? [['blob'], ['github']] : [['html', { open: 'never' }], ['allure-playwright']],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
      testIgnore: /security\.spec\.ts/,
    },
    {
      name: 'anonymous',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /security\.spec\.ts/,
    },
    {
      name: 'mobile',
      dependencies: ['setup'],
      use: { ...devices['Pixel 5'], storageState: 'e2e/.auth/user.json' },
      grep: /@mobile/,
    },
  ],
});
