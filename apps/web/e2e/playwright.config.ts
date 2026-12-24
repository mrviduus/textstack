import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// One suite, two targets (README.md).
const baseURL = process.env.BASE_URL ?? 'http://localhost:5173'
const apiURL = process.env.API_URL ?? 'http://localhost:8080'
const isCI = !!process.env.CI
// Step-by-step mode: a person resumes each step, so a test has no time limit.
const steps = !!process.env.E2E_STEPS

// "Debug Test" in VS Code (the Playwright extension sets PWDEBUG=console): the scenario stops before each step,
// at the line of the step. These two variables are how the extension gives Playwright a Babel plugin for the
// test files. They are not a public API: if a later Playwright does not read them, nothing stops, and a
// breakpoint on the first step plus Step Over (F10) does the same.
if (process.env.PWDEBUG === 'console') {
  process.env.PW_TEST_SOURCE_TRANSFORM = join(import.meta.dirname, 'step-stops.cjs')
  process.env.PW_TEST_SOURCE_TRANSFORM_SCOPE = join(import.meta.dirname, 'specs')
}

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
    // 3 min: the emulator's speed changes a lot from run to run. The same scenario took 35 s and then more than 90 s
    // (the sign-in and the first open of a book alone can take a minute). A full run had 6 of 49 out of time.
    { name: 'android', grepInvert: /@web/, fullyParallel: false, workers: 1, timeout: steps ? 0 : 180_000 },
    // A headless browser refuses the clipboard; the browser of a reader allows a copy after a click.
    { name: 'web', grepInvert: /@android/, use: { ...devices['Desktop Chrome'], permissions: ['clipboard-write'] } },
  ],

  // The Android target needs the web app too: the second device of a reader is a browser.
  webServer: [{
    // CI builds once in its own step (ci.yml e2e "Build web app"); every run serves that dist.
    command: isCI ? 'pnpm preview --port 5173' : 'pnpm dev',
    url: baseURL,
    reuseExistingServer: !isCI,
    env: { VITE_API_URL: apiURL },
  }],
})
