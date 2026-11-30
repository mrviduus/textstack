# apps/android

The Android app: a Capacitor shell around the android build of `apps/web` (ADR-035). It has no UI code of its
own. The same `applicationId` as the Expo app (`app.textstack.mobile`), so a Play update installs over it.

```bash
pnpm build:web                # apps/web: tsc, VITE_TARGET=android build into apps/web/dist-android, dist check
pnpm exec cap sync android    # copy the build and link the plugins into android/
cd android && ./gradlew :app:assembleDebug
pnpm check:permissions        # after ./gradlew :app:processReleaseMainManifest
```

- Build-time values of the bundle: `apps/web/android.env` (public, no secrets).
- Plugin versions: the pnpm catalog. `apps/web` imports the JS half, this package lists the same packages so
  `cap sync` links the native half.
- The reader frame: `ReaderFrameClient.java` serves `/reader/frame.html` from the APK with a fresh nonce per load and
  the headers of `packages/reader/src/frame.mjs` (nginx does this on the web). `pnpm check:reader-frame` holds the
  two equal.
- The Back key: `@capacitor/app`, handled in `apps/web/src/platform/android/backButton.ts` (what is open on top closes
  first, then one step back, then out of the app).
- App links: the manifest takes `https://textstack.app/reset-password` and `/en/reset-password` (the email link);
  `apps/web/src/platform/android/appLinks.ts` opens the page. A start from Recents carries no link
  (`MainActivity.java`). Android checks the link against
  `apps/web/public/.well-known/assetlinks.json`, so only a build signed with a key listed there opens it without a
  question. Test on a debug build: `adb shell am start -a android.intent.action.VIEW -d
  "https://textstack.app/en/reset-password?token=x" app.textstack.mobile`.
- `versionCode` in `android/app/build.gradle` starts at 100, above the Expo app's last Play code (44).
- Social login is Google only (`capacitor.config.json`): the other providers add the Facebook SDK and ad-ID
  permissions.
- The install move (#1643): the first launch over the Expo app copies that app's database
  (`files/SQLite/textstack-v2`) to the SQLite plugin's place (`databases/textstack-v2SQLite.db`) and reads the
  AsyncStorage keys this app uses (`InstallMove.java`, called from `apps/web/src/platform/android/installMove.ts`).
  The copy is compared with the source byte for byte and opened before it takes its name. The Expo app's files
  are never changed or deleted. The books stay in `files/v2/`. The tokens are not moved: the reader signs in once.
