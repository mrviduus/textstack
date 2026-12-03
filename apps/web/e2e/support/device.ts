import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AndroidDevice, Page } from '@playwright/test'

/** The Android device of the run, through `adb`. Only the `android` project calls this module. */

/** The e2e build of the shell (build type `e2e`): its own package id, beside the Play app and a debug build. */
export const PKG = 'app.textstack.mobile.e2e'
const ACTIVITY = `${PKG}/app.textstack.mobile.MainActivity`
const API_PORT = new URL(process.env.API_URL ?? 'http://localhost:8080').port || '80'
const ADB = join(process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk'), 'platform-tools/adb')

export function adb(...args: string[]): string {
  const serial = process.env.ANDROID_SERIAL
  return execFileSync(ADB, [...(serial ? ['-s', serial] : []), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

/** The app's `localhost:8080` is the API on this computer. */
export const mapApi = () => adb('reverse', 'tcp:8080', `tcp:${API_PORT}`)
export const launch = () => adb('shell', 'am', 'start', '-n', ACTIVITY)

/** A first run: no session, no books, the network on. */
export function resetApp() {
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable')
  adb('shell', 'pm', 'clear', PKG)
  mapApi()
  launch()
}

/**
 * The reader leaves the app (Home), the system ends it, and the reader opens it again. Home first: the app saves
 * what it holds when it goes to the background, as it does on a phone before the system can end it.
 */
export async function restartApp() {
  adb('shell', 'input', 'keyevent', 'HOME')
  // The one fixed wait of the suite: the app shows no sign that its save in the background is done.
  await new Promise((r) => setTimeout(r, 1000))
  adb('shell', 'am', 'force-stop', PKG)
  launch()
}

/** The reader leaves the app (Home) and comes back to it. The app stays alive: it starts a sync pass when it shows again. */
export function showAppAgain() {
  adb('shell', 'input', 'keyevent', 'HOME')
  launch()
}

/** The Back button of the device. */
export const pressBack = () => adb('shell', 'input', 'keyevent', 'BACK')

/**
 * No network: airplane mode, and no path to this computer (`adb reverse` does not need the network): not to the
 * API, not to the server of the test bundles (bundle.ts).
 */
export function networkOff() {
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable')
  adb('reverse', '--remove-all')
}

export function networkOn() {
  adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable')
  mapApi()
}

const within = <T>(ms: number, work: Promise<T>): Promise<T | null> =>
  Promise.race([work.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))])

/**
 * The page of the app's WebView. After a reset or a restart the app has a new process, and the device still
 * lists the WebView of the old one: take the WebView of the process that runs now.
 */
export async function attach(device: AndroidDevice): Promise<Page> {
  // 60 s: a broken live update bundle rolls back after the plugin's readyTimeout (30 s).
  for (const until = Date.now() + 60_000; Date.now() < until;) {
    const pid = Number(adb('shell', `pidof ${PKG} || true`).trim())
    const view = pid ? device.webViews().find((v) => v.pkg() === PKG && v.pid() === pid) : undefined
    const page = view ? await within(3000, view.page()) : null
    // A page with no script is not the app: a broken live update bundle shows one until it rolls back (bundle.ts).
    if (page && (await within(3000, page.evaluate(() => !!document.readyState && !!document.querySelector('script[src]'))))) {
      await assertLocalApi(page)
      return page
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`The app ${PKG} did not open. Run: pnpm e2e:android:setup --force`)
}

/**
 * The scenarios write data. A bundle that talks to production must never run them.
 * `http://localhost:8080` is in the bundle only when it is the API address (apps/web/src/api/base.ts): a build
 * with another address has no such text.
 */
async function assertLocalApi(page: Page) {
  const local = await page.evaluate(async () => {
    for (const s of Array.from(document.scripts)) {
      if (s.src && (await (await fetch(s.src)).text()).includes('http://localhost:8080')) return true
    }
    return false
  })
  if (!local) throw new Error('The installed e2e app does not talk to the local API. Run: pnpm e2e:android:setup --force')
}
