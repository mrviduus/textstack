import { test as base, expect, _android, type AndroidDevice, type Page } from '@playwright/test'
import { attach, networkOn, resetApp, restartApp } from './device'

export { expect }
export type Target = 'android' | 'web'
/** The target of the running scenario. Only `support/` reads it: a spec has no platform branch. */
export const target = (): Target => base.info().project.name as Target
export const API_URL = process.env.API_URL ?? 'http://localhost:8080'

type Step = <T>(title: string, body: () => Promise<T>) => Promise<T>

const STEPS = !!process.env.E2E_STEPS
const SLOW = Number(process.env.E2E_SLOW ?? 0)

/**
 * The first-visit questions are answered, so they do not cover the scenario: the cookie banner, the reading
 * screen's first-use tips, and the reader's native language (Ukrainian).
 */
const ANSWERS: Record<string, string> = {
  cookieConsent: 'rejected',
  'reader.onboarding.seen': '1',
  textstack_native_language: 'uk',
  textstack_native_language_confirmed: '1',
}

let current: Page | undefined
let androidDevice: AndroidDevice | null = null
/** The page a step pauses on. A helper that opens the app again (a restart) sets the new page. */
export const usePage = (page: Page) => { current = page; return page }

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
  return usePage(await attach(androidDevice))
}

export const test = base.extend<{ step: Step }, { device: AndroidDevice | null }>({
  device: [async ({}, use, info) => {
    if (info.project.name !== 'android') return use(null)
    const [device] = await _android.devices()
    if (!device) throw new Error('No Android device. Run: pnpm e2e:android:setup')
    androidDevice = device
    await use(device)
    await device.close()
  }, { scope: 'worker' }],

  page: async ({ device, browser, baseURL }, use) => {
    if (device) {
      resetApp()
      const page = await attach(device)
      await page.evaluate((answers) => { for (const [k, v] of Object.entries(answers)) localStorage.setItem(k, v) }, ANSWERS)
      await page.reload()
      // A scenario that failed with the network off must not leave the device offline.
      try { await use(usePage(page)) } finally { networkOn() }
      return
    }
    const context = await browser.newContext({ baseURL })
    await context.addInitScript((answers) => { for (const [k, v] of Object.entries(answers)) localStorage.setItem(k, v) }, ANSWERS)
    const page = await context.newPage()
    await page.goto('/')
    await use(usePage(page))
    await context.close()
  },

  /**
   * A scenario step in domain words. A failure points at the step's line in the spec.
   * `E2E_STEPS=1`: the scenario stops before each step, and a person resumes it in the Inspector.
   * `E2E_SLOW=<ms>`: a pause after each step, to watch a run.
   */
  step: async ({ page: _ }, use) => {
    await use((title, body) => base.step(title, async () => {
      if (STEPS) {
        console.log(`\n▶ ${title}`)
        await current?.pause()
      }
      const result = await body()
      if (SLOW) await new Promise((r) => setTimeout(r, SLOW))
      return result
    }, { box: true }))
  },
})
