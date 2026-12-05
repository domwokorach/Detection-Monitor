import { defineConfig, devices } from '@playwright/test'

// Tests run against the Vite dev server in demo mode (in-browser simulated data), so no backend is needed. Live-mode
// journeys (sign-in, API errors) stub the /api routes with deterministic responses instead of hitting a service.
const CI = !!process.env.CI

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: CI,
  // One retry in CI only to separate a genuine failure from an infrastructure blip; traces and videos are kept on retry.
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  reporter: CI ? [['github'], ['html', { open: 'never' }], ['json', { outputFile: 'playwright-report/results.json' }]] : 'list',
  expect: { timeout: 10_000 },
  use: { baseURL: 'http://localhost:5173', trace: 'on-first-retry', screenshot: 'only-on-failure', video: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-safari', use: { ...devices['iPhone 14'] } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !CI,
    timeout: 120_000,
  },
})
