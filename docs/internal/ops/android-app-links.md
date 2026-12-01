# Android App Links — making https links open the app

A verified https link opens TextStack on a phone that has the Android app. Today one link does
this: the password reset link of the email.

## How it works

1. The manifest (`apps/android/android/app/src/main/AndroidManifest.xml`) has an intent filter with
   `android:autoVerify="true"`. It takes `https://textstack.app` with the paths `/reset-password`
   and `/en/reset-password` (each also with a trailing `/`).
2. On install, Android fetches `https://textstack.app/.well-known/assetlinks.json`. The file must
   name the package `app.textstack.mobile` and the fingerprint of the key that signed the app.
3. When the reader taps the link, Android gives it to the app.
   `apps/web/src/platform/android/appLinks.ts` (`startAppLinks`) opens `/en/reset-password` with
   the link's query.

The shell has no custom scheme.

## Where the file lives, and why there

`apps/web/public/.well-known/assetlinks.json`.

- vite copies `public/` into `dist/`, and nginx serves `apps/web/dist`. So the file is at the site
  root with no nginx change. The `/.well-known/` blocks in `infra/nginx/textstack.conf` are exact
  matches for the MCP and OAuth metadata. `assetlinks.json` matches none of them, so `location /`
  serves the real file.
- Do not put the file on the server by hand. Every deploy replaces `apps/web/dist/` with the new
  bundle (`infra/scripts/swap-web-dist.sh`).

## The fingerprints

The file lists two SHA-256 fingerprints. `apps/web/src/lib/assetlinks.test.ts` checks the shape of
the file and the format of the fingerprints.

- **The app signing key.** Play re-signs every upload with this key, so it is the key of every
  install from Play. Google keeps the key, so the repo cannot know it.
- **The upload key.** `android-release.yml` signs the AAB with it. A build that you install
  yourself carries this key.

To get them, open Play Console → the app → **Test and release → Setup → App integrity → App
signing**. At the bottom of that page, the **Digital Asset Links JSON** section gives the snippet
with the app signing fingerprint. Copy it from there. Do not type hex by hand.

## Verifying after deploy

```bash
# 1. The site serves JSON, not a web page.
curl -sI https://textstack.app/.well-known/assetlinks.json | grep -i content-type
#    expect: application/json

# 2. Ask Android to check again. The app must be installed.
adb shell pm verify-app-links --re-verify app.textstack.mobile
adb shell pm get-app-links app.textstack.mobile
#    expect: textstack.app: verified    (1024 = verification failed)

# 3. The link itself.
adb shell am start -a android.intent.action.VIEW -d "https://textstack.app/en/reset-password?token=x"
#    expect: TextStack opens on the reset-password page, with no browser chooser
```

Android verifies at install time. After a change to the file, an installed app needs the
`--re-verify` command or a new install. A change to the file needs no new release run.

## History

Until 2026-08-27, every https link opened Chrome. The deleted Expo app (#1645) declared verified
links, but nginx answered `/.well-known/assetlinks.json` with the SPA's `index.html`. So the
verification failed. The fix added the file to `apps/web/public/`. The server half is unchanged.

## Not done: iOS

iOS has no app, so iOS Universal Links were never configured. `docs/STATUS.md` records this, so
nobody reads it as working.
