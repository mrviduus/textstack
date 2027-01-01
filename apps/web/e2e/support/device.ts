import { execFileSync } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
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

/** The book files that the app keeps on the device. */
export const bookFilesOnDevice = () => adb('shell', 'run-as', PKG, 'ls', 'files/v2/books').split(/\s+/).filter(Boolean)

/** The system's list of apps to share with is on the top of the screen. */
export const systemShareShown = () => /topResumedActivity=.*(chooser|intentresolver)/i.test(adb('shell', 'dumpsys', 'activity', 'activities'))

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

/** The network is on, but the server never answers: the app's API port goes to a socket that stays silent. */
export async function serverSilent() {
  const silent = createServer((socket) => socket.on('error', () => {}))
  await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
  silent.unref()
  adb('reverse', 'tcp:8080', `tcp:${(silent.address() as AddressInfo).port}`)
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

/** The app may show notifications, as if the reader allowed them in the system dialog (Android 13+). */
export const allowNotifications = () => adb('shell', 'pm', 'grant', PKG, 'android.permission.POST_NOTIFICATIONS')

/**
 * The app goes to the background: the reader is on the home screen. Resolves once Android has stopped the app's
 * screen: before that, a push still counts as one for an open app, and it shows no notification.
 */
export async function goHome() {
  adb('shell', 'input', 'keyevent', 'HOME')
  for (const until = Date.now() + 10_000; Date.now() < until;) {
    const resumed = adb('shell', 'dumpsys', 'activity', 'activities').match(/ResumedActivity[:=] ?ActivityRecord\{[^}]*\}/g) ?? []
    if (!resumed.some((r) => r.includes(`${PKG}/`))) {
      // The process importance follows the stop a moment later.
      // ponytail: a fixed wait; poll `cmd activity get-uid-state` if a slow emulator makes it too short.
      await new Promise((r) => setTimeout(r, 1500))
      return
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('The app did not go to the background')
}

/** The texts of the app's notifications in the system shade. */
export function notificationTexts(): string[] {
  const dump = adb('shell', 'dumpsys', 'notification', '--noredact')
  const texts: string[] = []
  // One record per notification: its package, then its extras (android.text=String (…)).
  for (const record of dump.split(/NotificationRecord\(/).slice(1)) {
    if (!record.includes(`pkg=${PKG}`)) continue
    for (const m of record.matchAll(/android\.(?:title|text)=String \((.*)\)/g)) texts.push(m[1])
  }
  return texts
}

/**
 * The screen as `uiautomator` XML. `windows`: every window, also the system's popups (`--windows`, not on old
 * Android images); else the active window only. A dump fails now and then while the screen moves: try again.
 */
function screenDump(windows = false): string {
  for (let tries = 3; ; tries--) {
    try {
      adb('shell', 'uiautomator', 'dump', ...(windows ? ['--windows'] : []), '/sdcard/e2e-ui.xml')
      return adb('shell', 'cat', '/sdcard/e2e-ui.xml')
    } catch (e) {
      if (tries <= 1) throw e
      execFileSync('sleep', ['0.5'])
    }
  }
}

/**
 * The nodes of the active window now, as `uiautomator` sees them. `text` and `className` are the node's own;
 * `box` is in device pixels.
 */
export function screenNodes(): { text: string; className: string; box: { x1: number; y1: number; x2: number; y2: number } }[] {
  const ui = screenDump()
  // The dump is XML: its attributes escape these characters.
  const unescape = (v: string) => v.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  return [...ui.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    const b = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
    if (!b) return []
    const [x1, y1, x2, y2] = b.slice(1).map(Number)
    return [{ text: unescape(node.match(/ text="([^"]*)"/)?.[1] ?? ''), className: node.match(/ class="([^"]*)"/)?.[1] ?? '', box: { x1, y1, x2, y2 } }]
  })
}

/**
 * The system's floating text menu (Copy, Select all, …) is on the screen. It is a popup window of the app with a
 * row of items (a LinearLayout). The selection handles are popup windows too, but with no row. Android 15 and later
 * draw the items on a surface, so the dump has no item texts.
 */
export function systemTextMenuShown(): boolean {
  const windows = [...screenDump(true).matchAll(/<window ([^>]*)>([\s\S]*?)<\/window>/g)]
  // No windows at all: this dump has another form, and a "no menu" would prove nothing.
  if (!windows.some(([, attrs]) => attrs.includes('type="TYPE_APPLICATION"'))) throw new Error('The screen dump has no app window')
  return windows.some(([, attrs, nodes]) => attrs.includes('title="Popup Window"') && nodes.includes('class="android.widget.LinearLayout"'))
}

/** A long press, as a finger holds the screen, at a point in device pixels. 2 s: a busy app gets a short one late, as a tap. */
export const longPress = (x: number, y: number) =>
  adb('shell', 'input', 'swipe', String(Math.round(x)), String(Math.round(y)), String(Math.round(x)), String(Math.round(y)), '2000')

/** A finger drag from one point to another, in device pixels. */
export const swipe = (x1: number, y1: number, x2: number, y2: number) =>
  adb('shell', 'input', 'swipe', ...[x1, y1, x2, y2].map((v) => String(Math.round(v))), '300')

/** A slow finger: it rests, moves in small steps, rests again and lifts. In device pixels; `hold` in seconds. */
export function drag(from: { x: number; y: number }, to: { x: number; y: number }, hold: number) {
  const steps = 10
  const at = (k: number) => `${Math.round(from.x + (to.x - from.x) * k / steps)} ${Math.round(from.y + (to.y - from.y) * k / steps)}`
  adb('shell', [
    `input motionevent DOWN ${at(0)}`, `sleep ${hold}`,
    ...Array.from({ length: steps }, (_, k) => `input motionevent MOVE ${at(k + 1)}`),
    'sleep 0.2', `input motionevent UP ${at(steps)}`,
  ].join('; '))
}

/** Opens the system shade and taps the app's notification that shows `text`. */
export function tapNotification(text: string) {
  adb('shell', 'cmd', 'statusbar', 'expand-notifications')
  // The shade opens with an animation: a dump at once can miss the notification.
  let node: ReturnType<typeof screenNodes>[number] | undefined
  for (let tries = 5; !node && tries > 0; tries--) {
    node = screenNodes().find((n) => n.text === text)
    if (!node) execFileSync('sleep', ['0.5'])
  }
  if (!node) throw new Error(`No notification "${text}" in the shade`)
  adb('shell', 'input', 'tap', String((node.box.x1 + node.box.x2) >> 1), String((node.box.y1 + node.box.y2) >> 1))
}
