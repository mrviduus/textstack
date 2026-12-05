#!/usr/bin/env node
// Fails if the shell's merged release manifest asks for a permission not listed here (ADR-035: the shell asks
// for the Expo app's permissions or fewer). Plugins add permissions at merge time, so the source manifest is
// not enough: run `./gradlew :app:processReleaseMainManifest` in android/ first.
// Block an unwanted one in android/app/src/main/AndroidManifest.xml with tools:node="remove";
// adopt a new one here with the reason, and update the Play listing and Data safety form to match.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const MERGED = fileURLToPath(new URL(
  '../android/app/build/intermediates/merged_manifest/release/processReleaseMainManifest/AndroidManifest.xml',
  import.meta.url,
))

const ALLOWED = new Map([
  ['android.permission.INTERNET', 'the app syncs with textstack.app'],
  ['android.permission.ACCESS_NETWORK_STATE', 'offline detection (@capacitor/network)'],
  ['android.permission.USE_BIOMETRIC', 'Keystore-backed token storage (capacitor-secure-storage)'],
  ['android.permission.USE_FINGERPRINT', 'Keystore-backed token storage on older devices (capacitor-secure-storage)'],
  ['app.textstack.mobile.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION', 'app-scoped, declared by androidx.core'],
  ['android.permission.VIBRATE', 'haptics (the WebView\'s vibrate call) and the reminder\'s vibration'],
  ['android.permission.POST_NOTIFICATIONS', 'the daily vocabulary reminder (@capacitor/local-notifications) and the friend request pushes'],
  ['com.google.android.c2dm.permission.RECEIVE', 'the friend request pushes through FCM (@capacitor/push-notifications, #1796)'],
  ['android.permission.RECEIVE_BOOT_COMPLETED', 'the reminder is scheduled again after a reboot (@capacitor/local-notifications)'],
  ['android.permission.WAKE_LOCK', 'delivering a scheduled reminder (@capacitor/local-notifications)'],
])

if (!existsSync(MERGED)) {
  console.error(`✗ No merged manifest at ${MERGED}\n  Run: cd android && ./gradlew :app:processReleaseMainManifest`)
  process.exit(1)
}
const requested = [...readFileSync(MERGED, 'utf8').matchAll(/<uses-permission\b[^>]*android:name="([^"]+)"/g)].map((m) => m[1])
// The app cannot work without INTERNET: its absence means the manifest was not parsed, not that it is clean.
if (!requested.includes('android.permission.INTERNET')) {
  console.error('✗ INTERNET is not in the merged manifest: the check read nothing')
  process.exit(1)
}
const unexpected = requested.filter((p) => !ALLOWED.has(p))
for (const p of requested.filter((p) => ALLOWED.has(p))) console.log(`  ok  ${p}  (${ALLOWED.get(p)})`)
if (unexpected.length) {
  console.error(`✗ ${unexpected.length} permission(s) not allowed:\n  ${unexpected.join('\n  ')}`)
  process.exit(1)
}
console.log(`✓ ${requested.length} permission(s), all allowed.`)
