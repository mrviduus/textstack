import { join } from 'node:path'
import { test as base, expect, _android, type AndroidDevice, type Browser, type Page } from '@playwright/test'
import { attach, networkOn, resetApp, restartApp } from './device'
import { stopBundleServer } from './bundleServer'
import { run } from './run'

export { expect }
export type Target = 'android' | 'web'
const androidPages = new WeakSet<Page>()
/**
 * The target of a page. Only `support/` reads it: a spec has no platform branch. In an Android run, the page of a
 * second device is a browser page, so the page says the target, not the run.
 */
export const target = (page: Page): Target => (androidPages.has(page) ? 'android' : 'web')
export const API_URL = process.env.API_URL ?? 'http://localhost:8080'

type Step = <T>(title: string, body: () => Promise<T>) => Promise<T>

const STEPS = !!process.env.E2E_STEPS
const SLOW = Number(process.env.E2E_SLOW ?? 0)
const SHOTS = process.env.E2E_SHOTS

/**
 * The first-visit questions are answered, so they do not cover the scenario: the cookie banner, the reading
 * screen's first-use tips, and the reader's native language (Ukrainian), with translations on. Not left to the app: on
 * Android it starts before these answers, and keeps translations off for a guest (#2107).
 */
const ANSWERS: Record<string, string> = {
  cookieConsent: 'rejected',
  'reader.onboarding.seen': '1',
  textstack_native_language: 'uk',
  textstack_native_language_confirmed: '1',
  textstack_translates: 'on',
}

let current: Page | undefined
let androidDevice: AndroidDevice | null = null
/** The page a step pauses on. A helper that opens the app again (a restart) sets the new page. */
export const usePage = (page: Page) => { current = page; return page }
const androidPage = (page: Page) => { androidPages.add(page); return usePage(page) }

/**
 * The reader closes TextStack and opens it again. In the Android app the app restarts, and the page is a new one.
 * On the web the page loads again.
 */
export async function openTextStackAgain(page: Page): Promise<Page> {
  if (!androidDevice) {
    await page.reload()
    return page
  }
  await restartApp()
  return androidPage(await attach(androidDevice))
}

async function browserPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL })
  await context.addInitScript((answers) => { for (const [k, v] of Object.entries(answers)) localStorage.setItem(k, v) }, ANSWERS)
  const page = await context.newPage()
  await page.goto('/')
  return page
}

export const test = base.extend<{ step: Step; secondDevice: Page }, { device: AndroidDevice | null }>({
  device: [async ({}, use, info) => {
    if (info.project.name !== 'android') return use(null)
    // The emulator starts, and the e2e app is built and installed, when they are not ready. When they are, this
    // takes a second. The first time it takes some minutes, so the limit is long.
    await run(process.execPath, [join(import.meta.dirname, '../android-setup.mjs')], join(import.meta.dirname, '..'))
    const [device] = await _android.devices()
    if (!device) throw new Error('No Android device. Run: pnpm e2e:android:setup')
    androidDevice = device
    await use(device)
    await device.close()
  }, { scope: 'worker', timeout: 30 * 60_000 }],

  page: async ({ device, browser, baseURL }, use) => {
    if (device) {
      resetApp()
      const page = await attach(device)
      // The app shows the empty library only after it read its device database. A reload during that read
      // can lock the database, and then no book opens.
      await page.getByRole('heading', { name: 'Your reader is ready' }).waitFor()
      await page.evaluate((answers) => { for (const [k, v] of Object.entries(answers)) localStorage.setItem(k, v) }, ANSWERS)
      await page.reload()
      // A scenario that failed with the network off must not leave the device offline.
      // Nor leave a test bundle for the next scenario (bundle.ts).
      try { await use(androidPage(page)) } finally { networkOn(); stopBundleServer() }
      return
    }
    const page = await browserPage(browser, baseURL)
    await use(usePage(page))
    await page.context().close()
  },

  /** A second device of the same reader: a browser with nothing in it, on both targets. */
  secondDevice: async ({ browser, baseURL }, use) => {
    const page = await browserPage(browser, baseURL)
    await use(page)
    await page.context().close()
  },

  /**
   * A scenario step in domain words. A failure points at the step's line in the spec.
   * A run under a debugger ("Debug Test" in VS Code) stops before each step: `step-stops.cjs` does that.
   * `E2E_STEPS=1`: the scenario stops before each step, and a person resumes it in the Inspector.
   * `E2E_SLOW=<ms>`: a pause after each step, to watch a run.
   * `E2E_SHOTS=<folder>`: a picture of the screen after each step, `<folder>/<target>/<scenario>-<n>.png`. The help
   * pages take their pictures from such a run (docs/help).
   */
  step: async ({ page: _ }, use, info) => {
    let n = 0
    await use((title, body) => base.step(title, async () => {
      if (STEPS) {
        console.log(`\n▶ ${title}`)
        await current?.pause()
      }
      const result = await body()
      if (SHOTS) {
        const name = info.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)
        await current?.screenshot({ path: join(SHOTS, info.project.name, `${name}-${++n}.png`) })
      }
      if (SLOW) await new Promise((r) => setTimeout(r, SLOW))
      return result
    }, { box: true }))
  },
})
