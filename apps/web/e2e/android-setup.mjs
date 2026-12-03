// Makes an Android device ready for the scenarios: a device (the emulator starts if none is connected), the e2e
// build of the app installed, and the app's localhost:8080 mapped to the API on this computer.
// An Android run calls this script by itself (support/test.ts). It does only the work that is not done:
// the app is built again only after a change of its code.
//
//   pnpm e2e:android:setup            only the work that is not done
//   pnpm e2e:android:setup --force    build and install again
//
// E2E_AVD: the emulator to start (default Pixel_7_Pro, or the first one of the list).
// ANDROID_SERIAL: the device to use when more are connected.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk')
const adbPath = join(sdk, 'platform-tools/adb')
const emulatorPath = join(sdk, 'emulator/emulator')
if (!existsSync(adbPath)) {
  throw new Error(`No Android SDK at ${sdk}. Install Android Studio, or set ANDROID_HOME (apps/web/e2e/README.md).`)
}
const serial = process.env.ANDROID_SERIAL
const adb = (...args) => execFileSync(adbPath, [...(serial ? ['-s', serial] : []), ...args], { encoding: 'utf8' })
const apiPort = new URL(process.env.API_URL ?? 'http://localhost:8080').port || '80'
const PKG = 'app.textstack.mobile.e2e'
const apk = join(root, 'apps/android/android/app/build/outputs/apk/e2e/app-e2e.apk')
const builtStamp = `${apk}.stamp`
const deviceStamp = '/data/local/tmp/textstack-e2e.stamp'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const devices = () => adb('devices').split('\n').slice(1).filter((l) => /\tdevice$/.test(l))

/** One value for the code that the app is built from: the tracked files, the changes in them, and the new files. */
function codeStamp() {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
  const code = ['--', 'apps/web', 'apps/android', 'packages', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', ':!apps/web/e2e', ':!*.md']
  const fresh = git('ls-files', '--others', '--exclude-standard', ...code).split('\n').filter(Boolean)
    .map((f) => { const s = statSync(join(root, f), { throwIfNoEntry: false }); return `${f} ${s?.size} ${s?.mtimeMs}` })
  // The test key of the live updates: the e2e app is built with its public half (apps/android capacitor.config.ts).
  // A pathspec cannot add it back under the `:!apps/web/e2e` exclusion, so its bytes go in here.
  const keys = ['live-update-test.pub.pem', 'live-update-test.key.pem']
    .map((f) => readFileSync(join(root, 'apps/web/e2e/fixtures', f), 'utf8')).join('\n')
  return createHash('sha256').update(git('ls-files', '-s', ...code)).update(git('diff', ...code)).update(fresh.join('\n'))
    .update(keys).digest('hex')
}

if (!devices().length) {
  const avds = existsSync(emulatorPath) ? execFileSync(emulatorPath, ['-list-avds'], { encoding: 'utf8' }).split('\n').filter((l) => /^[\w.-]+$/.test(l)) : []
  const avd = process.env.E2E_AVD ?? (avds.includes('Pixel_7_Pro') ? 'Pixel_7_Pro' : avds[0])
  if (!avd) throw new Error('No Android device and no emulator. Make an emulator in Android Studio (Device Manager), or connect a phone.')
  console.log(`No device: the emulator ${avd} starts.`)
  spawn(emulatorPath, ['-avd', avd, '-no-snapshot-save', '-no-boot-anim'], { detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; i < 120 && !devices().length; i++) await sleep(1000)
  if (!devices().length) throw new Error(`The emulator ${avd} did not start. List the emulators: ${emulatorPath} -list-avds`)
}
const booted = () => adb('shell', 'getprop', 'sys.boot_completed').trim() === '1'
for (let i = 0; i < 180 && !booted(); i++) await sleep(1000)
if (!booted()) throw new Error('The device did not finish its start in 3 minutes.')

const stamp = codeStamp()
const force = process.argv.includes('--force')
const installed = !force && adb('shell', 'pm', 'list', 'packages', PKG).includes(PKG)
  && adb('shell', `cat ${deviceStamp} 2>/dev/null || true`).trim() === stamp
if (!installed) {
  if (force || !existsSync(apk) || !existsSync(builtStamp) || readFileSync(builtStamp, 'utf8') !== stamp) {
    console.log('The e2e build of the app (it talks to the local API only). It takes some minutes…')
    execFileSync('pnpm', ['--filter', 'textstack-android', 'build:e2e'], { cwd: root, stdio: 'inherit' })
    // A change of the code during the build: the APK is of no known code, so the next run builds again.
    if (codeStamp() !== stamp) throw new Error('The code of the app changed during the build. Run again.')
    writeFileSync(builtStamp, stamp)
  }
  // An install that failed must never leave an older app to run.
  const result = adb('install', '-r', apk)
  if (!result.includes('Success')) throw new Error(`The e2e app did not install:\n${result}`)
  console.log('The e2e app is installed.')
  adb('shell', `echo ${stamp} > ${deviceStamp}`)
}
adb('reverse', 'tcp:8080', `tcp:${apiPort}`)
console.log(`The Android device is ready. The app's localhost:8080 is this computer's port ${apiPort}.`)
