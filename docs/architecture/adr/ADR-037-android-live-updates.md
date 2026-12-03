# ADR-037 — Android live updates

**Status:** Accepted (the owner approved the plan on 2026-12-03) · **Date:** 2026-12-03 · **Amends:** [ADR-035](ADR-035-one-ui-web-app-in-android-shell.md) (decision 7, updates), [ADR-029](ADR-029-foliate-for-v2-epub.md) and [ADR-032](ADR-032-one-engine-foliate-fork.md) (where the Android reader frame comes from) · **Issue:** #1762

## Context

The Android app is a Capacitor shell around the `android` build of the web app ([ADR-035](ADR-035-one-ui-web-app-in-android-shell.md)).
The web build ships inside the APK. So every change to `apps/web` or `packages/reader` needs a Play
release. The Google review of a release takes hours or days.

The old Expo app had over-the-air (OTA) updates. ADR-035 removed them and wrote: "a live-update path
comes later only if the store delay hurts." The store delay now hurts.

In this ADR, a **bundle** is one `android` build of the web app, packed as a zip. The APK holds one
bundle. A live update brings a newer bundle to the phone.

The live update must keep these properties:

- **Offline reading.** The app starts from a bundle on the device, never from the network.
- **Rollback.** A bundle that does not start must not leave the app broken.
- **Native compatibility.** A bundle must not run on a shell with older native code than the bundle needs.
- **The nonce CSP of the reader page** ([ADR-029](ADR-029-foliate-for-v2-epub.md)).
- **Play policy.** A live update changes only JS, HTML and CSS. It does not change the purpose of the app.

Today `ReaderFrameClient.java` serves `/reader/frame.html` from the APK assets. It fills a fresh nonce
on each load. If only the web app updated and the frame stayed in the APK, the frame and its
content-hashed page script would stop matching. The first update to `packages/reader` would then open
a blank reader.

## Decision

### 1. The plugin: `@capawesome/capacitor-live-update`

The plugin is MIT, needs no cloud service, and works with Capacitor 8. It does four things for us:

- It downloads a zip from a URL that we give it, and checks the RSA signature of the zip.
- It points the WebView at the new bundle with `setServerBasePath`.
- If the app does not call `ready()` in 30 seconds after a start (a slow phone needs that long), the plugin rolls back to the APK bundle.
- When a Play update installs a new APK, the plugin resets to the bundle of that APK.

Only one file imports the plugin: `apps/web/src/platform/android/liveUpdate.ts`, behind the platform
seam. Screens and hooks never call the plugin.

### 2. Bundles: built and signed in CI, published with the web app

The `web` job of `images.yml` already builds the web app on GitHub. It now also does these steps:

1. Build the `android` bundle.
2. Run the secret scan on the bundle.
3. Zip the bundle and sign the zip with the private key from a GitHub secret.
4. Write `manifest.json` and `<id>.zip` into the web dist, under `/android-bundles/<nativeLevel>/`.

The bundles ship in the same image as the web app. So no new service is necessary. A phone takes only a bundle that is newer than the one it runs
(`buildTime` in the manifest), so a deploy rollback does not move phones back. If the job has no key, the job publishes no bundle.

nginx serves `manifest.json` with `no-store`, and the zip as immutable.

### 3. The reader frame moves into the bundle

The frame (`frame.html` and its page script) is part of the bundle. `ReaderFrameClient.java` reads
`frame.html` from the bundle in use, not from the APK assets. The Java side still fills the nonce on
each load, with the same headers as today. The frame and the page script then always come from one build.

### 4. Native compatibility: an integer `nativeLevel`

The Capacitor config holds an integer `nativeLevel`. The first shell with live updates has level 1.
The app asks only for bundles of its own level, at `/android-bundles/<nativeLevel>/`. A shell with
older native code never sees a bundle that needs newer native code.

A CI check fails a pull request that changes native code and does not raise `nativeLevel`. A Play
release follows each raise of `nativeLevel`.

### 5. When a bundle applies

- The app downloads a new bundle in the background, on any network. A bundle is about 4 MB. The
  app downloads it only when the web part changed.
- The new bundle starts at the next cold start of the app. It never replaces the bundle in use while
  the reader reads.
- Every deploy to `main` publishes a bundle. Nobody chooses which deploys go to phones.

### 6. The version row

The version row of the Profile tab (#1757) shows the bundle id and its build time, beside the APK version.

## Trust model

- The private key signs bundles only in CI. The key is a GitHub secret. The server never holds it.
- The APK holds the public key. The plugin refuses a zip with no signature or with a bad signature.
  So a person who controls the server, but not the key, cannot send code to the phones.
- The key has no offline backup. This is the owner's choice. If the key is lost, the team makes a new
  key and ships one APK release with the new public key. Until the phones install that release, they
  get no live updates. They still run the last bundle that they have.

## Options rejected

- **A hosted live-update service.** The services cost money per month, or their owners are closing
  them. The app would depend on a third party to start new code on the phones.
- **Our own updater.** The plugin already has the download, the signature check, the switch and the
  rollback. To write them again gives no gain now. We keep this option as the fallback. Because only `liveUpdate.ts`
  imports the plugin, a replacement changes one file and the shell.
- **Do nothing.** Every web change keeps the Play delay of hours or days. Android fixes then reach
  readers later than web fixes.

## Consequences

- A web-only change reaches the phones in minutes, with no Play release. A new APK is necessary only
  when the native code changes.
- **Every merge to `main` reaches the phones, with no Android e2e run before it.** The rollback catches
  a bundle that does not start. It does not catch a bundle that starts but breaks the reader. The fix
  for that case is a merged revert or fix: it makes a newer bundle, and the phones take it.
- **The rollback goes to the APK bundle, not to the last good bundle.** After a rollback, the phone
  runs the code of its APK until the next good bundle comes.
- **A lost signing key needs one APK release.**
- The Android reader frame now comes from the bundle, not from the APK assets. That changes the
  Android frame source in ADR-029, ADR-032 and ADR-035 (decision 6). The web frame stays as it is.
- A pull request that changes native code must also raise `nativeLevel`, and a Play release must follow.
