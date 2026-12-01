// Makes an Android device ready for the scenarios: a device (the emulator starts if none is connected), the e2e
// build of the app installed, and the app's localhost:8080 mapped to the API on this computer.
//
//   pnpm e2e:android:setup            build, install, map
//   pnpm e2e:android:setup --no-build install the APK that is there, map
//
// E2E_AVD: the emulator to start (default Pixel_7_Pro). ANDROID_SERIAL: the device to use when more are connected.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library/Android/sdk')
const adbPath = join(sdk, 'platform-tools/adb')
const serial = process.env.ANDROID_SERIAL
const adb = (...args) => execFileSync(adbPath, [...(serial ? ['-s', serial] : []), ...args], { encoding: 'utf8' })
const apiPort = new URL(process.env.API_URL ?? 'http://localhost:8080').port || '80'
const apk = join(root, 'apps/android/android/app/build/outputs/apk/e2e/app-e2e.apk')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const devices = () => adb('devices').split('\n').slice(1).filter((l) => /\tdevice$/.test(l))

if (!devices().length) {
  const avd = process.env.E2E_AVD ?? 'Pixel_7_Pro'
  console.log(`No device: the emulator ${avd} starts.`)
  spawn(join(sdk, 'emulator/emulator'), ['-avd', avd, '-no-snapshot-save', '-no-boot-anim'], { detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; i < 120 && !devices().length; i++) await sleep(1000)
  if (!devices().length) throw new Error(`The emulator ${avd} did not start. List the emulators: ${join(sdk, 'emulator/emulator')} -list-avds`)
}
const booted = () => adb('shell', 'getprop', 'sys.boot_completed').trim() === '1'
for (let i = 0; i < 180 && !booted(); i++) await sleep(1000)
if (!booted()) throw new Error('The device did not finish its start in 3 minutes.')

if (!process.argv.includes('--no-build')) {
  console.log('The e2e build of the app (it talks to the local API only)…')
  execFileSync('pnpm', ['--filter', 'textstack-android', 'build:e2e'], { cwd: root, stdio: 'inherit' })
}
if (!existsSync(apk)) throw new Error(`No APK at ${apk}. Run without --no-build.`)
console.log(adb('install', '-r', apk).trim())
adb('reverse', 'tcp:8080', `tcp:${apiPort}`)
console.log(`Ready. The app's localhost:8080 is this computer's port ${apiPort}. Run: pnpm e2e:android`)
