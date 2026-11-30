# Android App Links — making https links open the app

A verified https link opens TextStack on a phone that has it installed. Until 2026-08-27 every such
link opened Chrome, and so did the password-reset email.

**Now** (the Android shell, `apps/android`): the manifest
(`apps/android/android/app/src/main/AndroidManifest.xml`) declares `autoVerify="true"` only for
`https://textstack.app/reset-password` and `/en/reset-password`. `apps/web/src/platform/android/appLinks.ts` opens
the page. The shell has no custom scheme. The sections below describe the 2026-08-27 fix in the Expo app
(deleted, #1645); the server half is unchanged.

## What was wrong

The Expo app's `app.json` (deleted) declared `autoVerify: true` for `https://textstack.app/en/books*` and
`/reset-password*`. On install, Android fetches `https://textstack.app/.well-known/assetlinks.json`
and checks that the site vouches for the app. It got the SPA's `index.html` with HTTP 200 — nginx's
catch-all `try_files $uri /index.html` answers every unknown path that way — so verification failed:

```
adb shell pm get-app-links app.textstack.mobile
  textstack.app: 1024          # 1024 = verification failed
```

The Expo app's custom scheme (`textstack://book/the-aeneid`) always worked; it needs no verification. Only
https links were affected — which is every link anyone would ever share.

## Where the file lives, and why there

`apps/web/public/.well-known/assetlinks.json`.

- vite copies `public/` into `dist/` verbatim, and nginx serves from `apps/web/dist`, so the file
  appears at the site root with no nginx change. The `/.well-known/` blocks nginx does have are exact
  matches for MCP/OAuth metadata; `assetlinks.json` matches none of them and
  falls through to `location /`, whose `try_files $uri /index.html` serves a real file when there is
  one.
- **Not** hand-placed on the server: `deploy.yml` builds with `emptyOutDir`, so anything dropped
  into `dist/` by hand dies at the next deploy.

## The one manual step: the fingerprint

The SHA-256 is not in this repo and cannot be — the AAB is signed by **Play App Signing**, so the
key lives with Google and EAS, not with the source.

```bash
cd apps/android
npx eas-cli credentials -p android      # Android → production → shows the fingerprints
```

Or Play Console → your app → **Test and release → Setup → App integrity → App signing**.

Copy the **App signing key certificate** SHA-256 (32 colon-separated hex bytes) into
`sha256_cert_fingerprints`.

Easiest route: the same page has a **Digital Asset Links JSON** section at the bottom where Google
generates the snippet with the app signing fingerprint already filled in — take it from there rather
than transcribing hex by hand. The upload key's fingerprints are listed separately, under
**Upload key certificate**, further up the page.

**List both keys.** Play re-signs uploads with the app signing key, but a build installed straight
from an `.aab`/`.apk` you built yourself carries the **upload** key. Listing both means the same file
verifies for Play installs and for local ones:

```json
"sha256_cert_fingerprints": [
  "AA:BB:…:FF",   // app signing key (Play installs — the one that matters for users)
  "11:22:…:99"    // upload key (locally installed builds)
]
```

Both fingerprints are filled in (the placeholder is gone). `apps/web/src/lib/assetlinks.test.ts`
pins the file's shape and the fingerprint format.

## Verifying after deploy

```bash
# 1. The site serves JSON, not a web page.
curl -sI https://textstack.app/.well-known/assetlinks.json | grep -i content-type
#    expect: application/json           (before the fix: text/html)

# 2. Ask Android to re-check. Needs the app installed.
adb shell pm verify-app-links --re-verify app.textstack.mobile
adb shell pm get-app-links app.textstack.mobile
#    expect: textstack.app: verified    (before the fix: 1024)

# 3. The link itself.
adb shell am start -a android.intent.action.VIEW -d "https://textstack.app/en/reset-password?token=x"
#    expect: TextStack opens on the reset-password page, with no browser chooser
```

Verification runs at install time, so an already-installed build needs the `--re-verify` above (or a
reinstall) after the file goes live. Nothing in the app changes; no new release run.

## Not done: iOS

iOS has no app, so iOS Universal Links were never configured. This is recorded in `docs/STATUS.md` so it does
not read as working.
