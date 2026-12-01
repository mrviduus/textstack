import { defineConfig, devices } from '@playwright/test'

// One suite, two targets (README.md). `E2E_TARGET` is the target of this run: the package scripts set it.
const target = process.env.E2E_TARGET === 'android' ? 'android' : 'web'
const baseURL = process.env.BASE_URL ?? 'http://localhost:5173'
const apiURL = process.env.API_URL ?? 'http://localhost:8080'
const isCI = !!process.env.CI
// Step-by-step mode: a person resumes each step, so a test has no time limit.
const steps = !!process.env.E2E_STEPS

export default defineConfig({
  testDir: './specs',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: steps ? 1 : isCI ? 3 : undefined,
  timeout: steps ? 0 : 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  outputDir: 'test-results',
  globalSetup: './global-setup.ts',

  use: {
    baseURL,
    // Locally each run has a trace, so the report can replay a scenario that passed.
    trace: isCI ? 'retain-on-failure' : 'on',
    screenshot: 'only-on-failure',
  },

  projects: [
    // The real Android app on an emulator or a phone. One device, so one scenario at a time.
    { name: 'android', grepInvert: /@web/, fullyParallel: false, workers: 1 },
    { name: 'web', grepInvert: /@android/, use: { ...devices['Desktop Chrome'] } },
  ],

  webServer: target === 'web'
    ? [{
        // CI builds once in its own step (ci.yml e2e "Build web app"); every run serves that dist.
        command: isCI ? 'pnpm preview --port 5173' : 'pnpm dev',
        url: baseURL,
        reuseExistingServer: !isCI,
        env: { VITE_API_URL: apiURL },
      }]
    : [],
})
