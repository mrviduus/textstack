# apps/android

The Android app: a Capacitor shell around the android build of `apps/web` (ADR-035). It has no UI code of its
own. It has the `applicationId` of the Expo app that it replaced (`app.textstack.mobile`; that app was deleted, #1645),
so a Play update installs over it. Guide for agents: [`CLAUDE.md`](CLAUDE.md).

```bash
pnpm build:web                # apps/web: tsc, VITE_TARGET=android build into apps/web/dist-android, dist check
pnpm exec cap sync android    # copy the build and link the plugins into android/
cd android && ./gradlew :app:assembleDebug
pnpm check:permissions        # after ./gradlew :app:processReleaseMainManifest
```

- Build-time values of the bundle: `apps/web/android.env` (public, no secrets).
- Plugin versions: the pnpm catalog. `apps/web` imports the JS half, this package lists the same packages so
  `cap sync` links the native half.
- The reader frame: `ReaderFrameClient.java` serves `/reader/frame.html` of the bundle in use (the APK's, or a live update's) with a fresh nonce per load and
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
- `versionCode` in `android/app/build.gradle` is 100, above the Expo app's last Play code (44). The release
  workflow gives each build its own code (`ANDROID_VERSION_CODE` = 100 + the run number).
- Release: `.github/workflows/android-release.yml` (manual). It builds the AAB, signs it with the Play upload key
  from the repo secrets, and uploads it to the Play track in its `track` input (`internal` or `production`) only
  when asked. Every deploy publishes a new web bundle (live updates, #1762); a native change needs a `nativeLevel` raise and a new run. Steps and secrets:
  [`docs/internal/ops/play-store-release.md`](../../docs/internal/ops/play-store-release.md).
- Errors: the bundle reports to Sentry with the tag `service: android` when the build has `VITE_SENTRY_DSN`
  (the release workflow reads the repo variable `ANDROID_SENTRY_DSN`). A debug build reports nothing.
- Social login is Google only (`capacitor.config.ts`): the other providers add the Facebook SDK and ad-ID
  permissions.
- The install move (#1643): the first launch over the Expo app (deleted, #1645) copies that app's database
  (`files/SQLite/textstack-v2`) to the SQLite plugin's place (`databases/textstack-v2SQLite.db`) and reads the
  AsyncStorage keys this app uses (`InstallMove.java`, called from `apps/web/src/platform/android/installMove.ts`).
  The copy is compared with the source byte for byte and opened before it takes its name. The Expo app's files
  are never changed or deleted. The books stay in `files/v2/`. The tokens are not moved: the reader signs in once.
