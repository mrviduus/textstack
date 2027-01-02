# apps/android: the Android shell

The Android app is a Capacitor shell around the `android` build of the web app (`apps/web`, ADR-035). The shell has
no UI code of its own. Package: `app.textstack.mobile`. iOS has no app. Details: [`README.md`](README.md).

## Commands

```bash
pnpm build:web                # apps/web: tsc + VITE_TARGET=android build into apps/web/dist-android + dist check
pnpm sync                     # cap sync android: copy the build and link the plugins into android/
pnpm build:debug              # build:web + cap sync + ./gradlew :app:assembleDebug (debug APK)
pnpm build:e2e                # the app the e2e scenarios drive: build type `e2e`, package app.textstack.mobile.e2e, local API only
                              # it ends with build:web + sync again, so the next debug or release build has the production bundle
pnpm check:permissions        # the merged release manifest's permissions (after ./gradlew :app:processReleaseMainManifest)
pnpm check:reader-frame       # ReaderFrameClient.java serves the reader frame of the bundle in use with the headers of frame.mjs
```

From the repo root: `pnpm --filter textstack-android build:debug`. The e2e scenarios (`apps/web/e2e/README.md`) run on the real app: `pnpm e2e:android` (it starts the emulator and builds the e2e app when they are not ready). The `e2e` build type has its own source set (`android/app/src/e2e`: cleartext to `localhost` only, the name "TextStack E2E"); the release build has none of it. CI job `android` (`ci.yml`) runs the build and
both checks on every web or shell change.

## Where things are

- Native code: `android/app/src/main/java/app/textstack/mobile/` (`MainActivity.java`, `ReaderFrameClient.java`,
  `ShellPlugin.java`, `InstallMove.java`).
- `ShellWebView.java` replaces Capacitor's WebView through `res/layout/capacitor_bridge_layout_main.xml`, a copy of
  Capacitor's layout with the same name. While the reader is on the screen, its text gets no system text menu (#1854); text fields keep it. At each
  Capacitor update, compare the copy with Capacitor's file. The e2e scenario
  `specs/reading/select-text-no-system-menu.spec.ts` does a real long press and fails if the menu comes back.
- The platform seam: `apps/web/src/platform/` (`android.ts`, `android.reader.ts`). The Android half is
  `apps/web/src/platform/android/` (its own README). Screens never ask which platform runs them.
- Build-time values: `apps/web/android.env` (public, no secrets). Plugin versions: the pnpm catalog.
- Reading needs no token and no network: the book file stays on the device (`hostStorage.ts`, `localLibrary.ts`).

## Release

- `.github/workflows/android-release.yml`, manual. Inputs: `upload` (default false), `track` (`internal` or
  `production`). It builds the AAB with Gradle, signs it with the Play upload key and, with `upload`, runs
  `eas submit` with the `track` profile of `eas.json`.
- `gh workflow run android-release.yml -f upload=true -f track=production`. Production goes to every user at 100%.
- versionCode = 100 + the run number. A re-run has the same code: start a new run.
- **Live updates (#1762).** Each deploy publishes a signed web bundle (`images.yml`). An APK takes it as a live update when it has the
  public key (`live-update.pub.pem`; `apps/web/src/platform/android/liveUpdate.ts`). A new bundle starts at the
  next cold start. A native change (a plugin, the Java code, the manifest) needs a raise of `nativeLevel` in
  `capacitor.config.ts` and a new release run. Play has no rollback: the fix is a new run. A raise stops the live updates
  of the older APKs. Do not raise it when the same bundle works on the older APKs too. Capacitor never answers a call to a
  method that the APK does not have, so the APK must first say that it has it (`icon` in `ShellPlugin.setUnderBars`).
- Runbook and secrets: [`docs/internal/ops/play-store-release.md`](../../docs/internal/ops/play-store-release.md).
