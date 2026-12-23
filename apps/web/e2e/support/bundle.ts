import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, sign } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { adb, PKG } from './device'
import { serveFile } from './bundleServer'
import { expect } from '@playwright/test'
import { openProfile } from './telegram'

/**
 * The live updates (#1762): a test bundle of the Android app, signed with the test key of fixtures/ (the e2e app
 * has its public key: TEXTSTACK_E2E=1 in apps/android capacitor.config.ts). A local server gives it to the app at
 * `http://localhost:8090/android-bundles/<level>/` (VITE_LIVE_UPDATE_URL of android.e2e.env), through `adb reverse`.
 * Only the `android` project calls this module.
 */
/** The level of the app, as publish-bundle.mjs reads it. */
const NATIVE_LEVEL = Number(readFileSync(new URL('../../../android/capacitor.config.ts', import.meta.url), 'utf8').match(/nativeLevel:\s*(\d+)/)?.[1])
if (!Number.isInteger(NATIVE_LEVEL) || NATIVE_LEVEL < 1) throw new Error('apps/android/capacitor.config.ts has no nativeLevel')
const KEY = readFileSync(new URL('../fixtures/live-update-test.key.pem', import.meta.url), 'utf8')
/** The build time that a new bundle shows on the Profile tab: "2 Jan 2030" (midday UTC: the same day in most time zones). */
export const NEW_BUILD_TIME = '2030-01-02T12:00:00.000Z'

/** The bundle of the installed e2e app: the web part of its APK. */
function installedBundle(): string {
  const dir = mkdtempSync(join(tmpdir(), 'textstack-bundle-'))
  const apk = adb('shell', 'pm', 'path', PKG).split('\n')[0].replace(/^package:/, '').trim()
  adb('pull', apk, join(dir, 'app.apk'))
  execFileSync('unzip', ['-q', join(dir, 'app.apk'), 'assets/public/*', '-d', dir])
  return join(dir, 'assets/public')
}

/** Zips and signs `root`, and puts the zip and the manifest on the server. The id of the bundle. */
async function publish(root: string): Promise<string> {
  const id = randomBytes(6).toString('hex')
  const zip = join(root, '..', `${id}.zip`)
  execFileSync('zip', ['-qr', zip, '.'], { cwd: root })
  const bytes = readFileSync(zip)
  const manifest = {
    id,
    nativeLevel: NATIVE_LEVEL,
    checksum: createHash('sha256').update(bytes).digest('hex'),
    signature: sign('sha256', bytes, KEY).toString('base64'),
    // The app takes only a bundle newer than its own (liveUpdate.ts).
    buildTime: NEW_BUILD_TIME,
  }
  const base = `/android-bundles/${NATIVE_LEVEL}`
  await serveFile(`${base}/${id}.zip`, bytes)
  await serveFile(`${base}/manifest.json`, Buffer.from(JSON.stringify(manifest)))
  return id
}

/**
 * A new bundle: the app's own, with another build time, and the reader page script under a new name. The reader
 * opens a book only when frame.html comes from this bundle: the APK's frame.html names the old script.
 */
export async function publishNewBundle(): Promise<string> {
  const root = installedBundle()
  const assets = join(root, 'assets')
  // Vite puts the `__BUILD_TIME__` literal at every use (the version row, the newer-only rule): change all of them.
  const times = new Set<string>()
  for (const f of readdirSync(assets).filter((f) => f.endsWith('.js'))) {
    const js = readFileSync(join(assets, f), 'utf8')
    const changed = js.replace(/"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z"/g, (time) => { times.add(time); return JSON.stringify(NEW_BUILD_TIME) })
    if (changed !== js) writeFileSync(join(assets, f), changed)
  }
  if (times.size !== 1) throw new Error(`The bundle has ${times.size} build times, not one: ${[...times].join(', ')}.`)
  const reader = join(root, 'reader')
  const frame = join(reader, 'frame.html')
  const script = /src="\/reader\/(page\.[0-9a-f]+\.js)"/.exec(readFileSync(frame, 'utf8'))?.[1]
  if (!script) throw new Error('The bundle has no reader page script.')
  renameSync(join(reader, script), join(reader, `new-${script}`))
  writeFileSync(frame, readFileSync(frame, 'utf8').replace(`/reader/${script}`, `/reader/new-${script}`))
  return publish(root)
}

/** A broken bundle: it has an index.html, but no app. It never tells the plugin that it started. */
export async function publishBrokenBundle(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'textstack-bundle-'))
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>Broken</title><p>A broken bundle.</p>')
  return publish(root)
}

/**
 * The app downloaded the bundle and starts it at the next cold start. The download runs in the background and
 * shows nothing on the screen, so the test asks the plugin in the WebView.
 */
export async function expectBundleDownloaded(page: Page, id: string) {
  await expect.poll(() => page.evaluate(async () => {
    const plugins = (window as unknown as { Capacitor: { Plugins: Record<string, { getNextBundle(): Promise<{ bundleId: string | null }> }> } }).Capacitor.Plugins
    return (await plugins.LiveUpdate.getNextBundle()).bundleId
  }), { timeout: 60_000 }).toBe(id)
}

/** The Profile tab's version row names the bundle that runs: `bundle <id>` and its build time, or "built in". */
export async function expectBundleOnProfile(page: Page, id: string | null) {
  await openProfile(page)
  const row = page.getByText(/^\d[\w.]* \(\d+\) · /)
  if (id) {
    await expect(row).toContainText(`bundle ${id.slice(0, 7)}`)
    await expect(row).toContainText('2 Jan 2030')
  } else {
    await expect(row).toContainText('built in')
  }
}
