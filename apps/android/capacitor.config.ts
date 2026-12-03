/// <reference types="@capawesome/capacitor-live-update" />
// The shell's Capacitor config. A .ts file, not .json: the e2e build (`pnpm build:e2e`) sets TEXTSTACK_E2E=1 and
// gets the test public key of the live updates (apps/web/e2e/fixtures). Then a scenario can sign a test bundle.
// The Capacitor CLI loads this file as CommonJS: `__dirname`, not `import.meta`.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The public key that checks the signature of a live update bundle (#1762). The private key is a GitHub secret
 * only. With no key file, the app takes no live update (`Shell.nativeLevel()` says `signed: false`).
 */
const keyFile = process.env.TEXTSTACK_E2E === '1'
  ? join(__dirname, '../web/e2e/fixtures/live-update-test.pub.pem')
  : join(__dirname, 'live-update.pub.pem')
const publicKey = existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : undefined

const config: CapacitorConfig = {
  appId: 'app.textstack.mobile',
  appName: 'TextStack',
  webDir: '../web/dist-android',
  android: { path: 'android' },
  plugins: {
    SystemBars: { insetsHandling: 'disable' },
    LocalNotifications: { smallIcon: 'ic_stat_reminder', iconColor: '#C4704B' },
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
    },
    // A bundle is for one native level only. Raise the level in the PR that changes the native code (a plugin,
    // the Java code, the manifest). A Play release follows each raise.
    Shell: { nativeLevel: 1 },
    LiveUpdate: {
      publicKey,
      // A bundle that does not call ready() in 30 s rolls back to the APK's bundle. The app never takes it again.
      // The timer starts when Capacitor loads; ready() comes after platform.ready() (up to 7 s) and the first render.
      readyTimeout: 30000,
      autoBlockRolledBackBundles: true,
      autoDeleteBundles: true,
      autoUpdateStrategy: 'none',
    },
  },
}

export default config
