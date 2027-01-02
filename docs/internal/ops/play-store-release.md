# Play Store release runbook

How a build reaches Android users, and the answers you will be asked for again and
cannot look up anywhere else. Play offers no export of the Data Safety form, so the
copy below **is** the record — update it in the same commit that changes the answer.

Live status lives in [`docs/STATUS.md`](../../STATUS.md). This file is the mechanics.

---

## The Android shell (ADR-035)

The Android app is the shell `apps/android`: a Capacitor shell around the `android` build of the web app. It is in
Play production since 2026-11-30 (1.2.0, version code 106). A release is by hand:
[`.github/workflows/android-release.yml`](../../../.github/workflows/android-release.yml).

```bash
gh workflow run android-release.yml                  # build and sign; the AAB is a workflow artifact
gh workflow run android-release.yml -f upload=true   # the same, then upload to the internal track
gh workflow run android-release.yml -f upload=true -f track=production   # every user, 100%
```

- **A web change needs no run.** Every deploy publishes a live update bundle (see "Live updates"). A native
  change still needs a run. Play has no rollback: the fix is a new run.
- The workflow builds the android bundle of `apps/web`, runs `cap sync`, builds the AAB with Gradle and signs it
  with the Play **upload key**. Then it runs `pnpm check:permissions` and `pnpm check:reader-frame`.
- The upload is `eas submit --path` from `apps/android`, with the profile named by `track`. The profiles are in
  `apps/android/eas.json`; `apps/android/app.json` holds only the EAS project id and the package. The Play service
  account stays on EAS, so no profile sets `serviceAccountKeyPath` and CI needs no key file. The workflow needs the
  `EXPO_TOKEN` secret for this step.
- The run waits for the result of the submission. The submission can wait in the EAS queue for more than an hour,
  so the job limit is 150 minutes. If a run stops before the result, read the submission page on expo.dev first.
  Do not start a second run for the same change: it uploads a second build.
- The profile name **is** the track (`submit.<profile>.android.track`): `internal`, `closed` (`alpha`),
  `production`, all with `releaseStatus: completed`. The workflow offers only `internal` and `production`.
- `versionCode` = 100 + the workflow's run number. A re-run of a run has the same code, and Play refuses it:
  start a new run.
- `versionName` (the version users see) is in `apps/android/android/app/build.gradle`. Change it by hand.
- History: the codes below 100 were the Expo app's (the last one was 44). That app is deleted (#1645).
- Set the secrets one time. The keystore and its three values come from `eas credentials -p android`
  (download the keystore). Do not paste a value into a chat, an issue or a commit.

  ```bash
  base64 -i <keystore file> | gh secret set ANDROID_UPLOAD_KEYSTORE_B64
  gh secret set ANDROID_UPLOAD_KEYSTORE_PASSWORD     # each command asks for the value
  gh secret set ANDROID_UPLOAD_KEY_ALIAS
  gh secret set ANDROID_UPLOAD_KEY_PASSWORD
  gh variable set ANDROID_SENTRY_DSN                 # optional; without it the shell reports no errors
  ```

  Delete the downloaded keystore file after that.
- A user of the Expo app gets the shell as an update **over** it. The first launch moves the library
  (`apps/android/README.md`, "The install move"). The reader signs in one time.

## Live updates (#1762, ADR-037)

Every deploy to `main` publishes a signed bundle of the web app for the Android app. The phones download it in the
background, and it starts at the next cold start. A web-only change reaches the phones with no Play release.

**How it is published.** The `web` job of [`images.yml`](../../../.github/workflows/images.yml) does these steps:

1. It builds the `android` target of `apps/web` and runs `cap sync android` (no Gradle).
2. It runs the secret scan on the synced folder `apps/android/android/app/src/main/assets/public`.
3. [`apps/android/scripts/publish-bundle.mjs`](../../../apps/android/scripts/publish-bundle.mjs) zips the folder and
   signs the zip. It writes `android-bundles/<nativeLevel>/manifest.json` and `<id>.zip` into the web dist.

The bundle ships in the web image, and nginx serves it at `https://textstack.app/android-bundles/<nativeLevel>/`.
The id is a hash of the files. A deploy that does not change the app (a backend-only deploy) gives the same id, and
the phones download nothing. The manifest has the bundle's build time (`buildTime`, the time of the last commit
that changed the app). A phone takes only a bundle that is newer than the one it runs, so a new APK never takes an
older bundle.

**A bad bundle on the phones.** A deploy rollback does not help: the rolled-back bundle is older, and the phones
do not take it. Merge a revert (or a fix) instead. Its commit is newer, so the phones take its bundle.

Check the bundle of production: `curl https://textstack.app/android-bundles/1/manifest.json`.

**The signing key.** The private key (PEM, PKCS#8) is the GitHub secret `ANDROID_BUNDLE_SIGNING_KEY`, and only
there. deploy.yml gives it to `images.yml`; only the publish step reads it. The public key is in the APK:
`apps/android/live-update.pub.pem`, through `capacitor.config.ts`. The publish step fails if the two keys do not
match. Without the secret, the job publishes no bundle, and the deploy continues.

- **No backup, by the owner's decision.** Nobody keeps a copy of the private key.
- **A lost or leaked key:** make a new key pair, set the new secret, and commit the new public key. Raise
  `nativeLevel` in the same pull request, then do one Play release. Until a phone installs that release, it gets no
  live updates, but it keeps the bundle that it has.

  ```bash
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out key.pem
  openssl pkey -in key.pem -pubout -out apps/android/live-update.pub.pem
  gh secret set ANDROID_BUNDLE_SIGNING_KEY < key.pem
  rm key.pem
  ```

**The stop switch.** To stop the publishing, set the repository variable `ANDROID_BUNDLES` to `off`
(`gh variable set ANDROID_BUNDLES --body off`). Then deploy: the new web image has no bundle, so the manifest is a
404, and the phones keep the bundle that they have. Do not delete the secret to stop: the key has no backup. To
start again: `gh variable delete ANDROID_BUNDLES`, then deploy. A bad bundle that already reached the phones goes
away only with a newer good one (a merged revert or fix).

**When a native level raise and a Play release are necessary.** A bundle goes only to the APKs of its
`nativeLevel` (`capacitor.config.ts`). Raise the level in the pull request that changes any of these:

- The native project: files under `apps/android/android/` (the Java code, `AndroidManifest.xml`, Gradle files).
- `apps/android/capacitor.config.ts`.
- A plugin: the dependencies of `apps/android/package.json`, or their versions in the pnpm catalog.
- The public key, `apps/android/live-update.pub.pem` (the check does not see this one).

The step "Native level" of the CI job `docs-links` ([`tools/checks/check-native-level.mjs`](../../../tools/checks/check-native-level.mjs))
fails a pull request that changes the native code and keeps the level. After the merge, do a Play release. Until
the phones install it, they get no new bundles, because the server has bundles of the new level only.

## The update bar in the app

When Play has a newer version, the library shows a bar with "Update" (`AppUpdateBar.tsx`). The reader can go on reading
while Play downloads, then a restart installs the version. Play gives the answer (in-app updates, `ShellPlugin.java`), so:

- The bar comes only after Google approved the release and offers it to that phone.
- It works only in an app that came from Play. A debug build and the e2e app never show it.
- "×" hides the bar for that version code. The next version asks again.
- Only apps with `nativeLevel` 9 or higher have it.

The e2e scenario puts its own answers in the place of Play's. To check the Java code, use `FakeAppUpdateManager` of the
same library in a local build, and do not commit it.

## Permissions

The allowlist and the reason for each permission live in `apps/android/scripts/check-android-permissions.mjs`.
The CI job `android` and the release workflow run it. By hand:

```bash
cd apps/android
pnpm build:web && pnpm exec cap sync android
(cd android && ./gradlew :app:processReleaseMainManifest)
pnpm check:permissions
```

It reads the **merged** release manifest: plugins add permissions at merge time. Block an unwanted one in
`apps/android/android/app/src/main/AndroidManifest.xml` with `tools:node="remove"` (today: `USE_CREDENTIALS`,
`SCHEDULE_EXACT_ALARM`). Adopt a new one in the script with its reason, and update the Play listing and the Data
Safety form to match. Before a production release, also check the real artifact
(`bundletool dump manifest --bundle=app.aab`) and Play Console → App bundle explorer → Permissions, which is the
only authoritative view.

Play flags a permission declaration (for example, foreground service) while **any active release on any track**
carries the permission. Supersede or deactivate that release instead of filling in the form.

## Data Safety answers

Not checked since the move to the Capacitor shell. The answers were written for the Expo app (deleted
2026-11-30, #1645). For example, the shell has no Expo updates, so it has no "Expo update client ID".

**Submitted for review 2026-10-07** (Play Console → Publishing overview, exactly as below).

The answers to give, re-derived from the code on 2026-10-06 (the previous table said "no
crash SDK on mobile" a month after mobile Sentry was armed, and left out User IDs, Device
IDs and search). **Fill this form and the privacy policy in the same sitting** — a Data
Safety declaration that contradicts the policy is a suspension category, not a warning
category. Over-declaring is safe; under-declaring is the suspension risk.

Play's terms, briefly: *collected* = leaves the device, SDKs included; *shared* = goes to a
third party, except a **service provider** acting on our instructions, a transfer the user
starts (the MCP connectors), or anonymous data. Play does not ask "linked to identity" —
that is Apple's question.

**Data collection and security**

| Question | Answer |
|---|---|
| Collects or shares required user data types? | Yes |
| All data encrypted in transit? | Yes (HTTPS only, Cloudflare in front) |
| Account creation methods | Username and password; OAuth (Google). The Android shell's social login is Google only (`apps/android/capacitor.config.ts`), so Apple is not on the Android form |
| Delete-account URL | `https://textstack.app/en/delete-account` |
| Users can request deletion? | Yes — Profile → Delete account (or Delete guest data), the website, or email |
| Delete some data without deleting the account? | **No** (as submitted 2026-10-07). Items can be deleted one by one in the app, but "Yes" requires a separate public page with the steps, which does not exist. Add that page first, then switch to Yes |
| Independent security review (MASA)? | No |

**Data types** — everything not listed is *not collected* (location, financial, health,
messages, audio, contacts, calendar, browsing, installed apps, phone, address, advertising
ID). Nothing is *ephemeral*: every path writes to a cache, a trace table, a log or a backup.

| Category → type | Collected | Shared | Required? | Purposes |
|---|---|---|---|---|
| Personal info → Name | Yes | No | Optional | App functionality, Account management |
| Personal info → Email address | Yes | No | Optional | App functionality, Account management |
| Personal info → User IDs | Yes | No | **Required** | App functionality, Account management, Fraud prevention & security |
| Personal info → Other info (native language) | Yes | No | Optional | App functionality, Personalization |
| Photos and videos → Photos (avatar) | Yes | No | Optional | App functionality, Account management |
| Files and docs (uploads; passages for translate/explain/speech) | Yes | **Yes** | Optional | App functionality |
| App activity → App interactions (progress, sessions, goals, achievements, review answers) | Yes | No | **Required** | App functionality, Personalization |
| App activity → In-app search history | Yes | No | Optional | App functionality |
| App activity → Other user-generated content (highlights, notes, bookmarks, vocabulary, collections, tutor, assistant insights) | Yes | **Yes** | Optional | App functionality, Personalization |
| App info and performance → Crash logs | Yes | No | Required | Analytics |
| App info and performance → Diagnostics (Sentry traces, 10%) | Yes | No | Required | Analytics |
| Device or other IDs (Sentry installation ID, Firebase installation ID and push token) | Yes | No | Required | App functionality, Analytics |

Why:
- **User IDs and App interactions are Required.** Opening any book on mobile mints a guest
  account (`SessionGate`), so reading always creates an ID and syncs progress.
- **Files and docs / Other UGC → Shared: Yes**, for two recipients we have no contract with:
  Microsoft's consumer Edge read-aloud endpoint (`EdgeTtsClient.cs`) gets passages, words
  and saved sentences; Open Library gets upload titles and authors. OpenAI (translate,
  explain, tutor, and every upload's title + author + first 600 characters of chapter one)
  is disclosed in the policy and not relied on as a service provider under a signed DPA —
  these rows say Yes either way.
- **Crash logs, Diagnostics, Device IDs → Shared: No.** Sentry and Google
  (Firebase Cloud Messaging) are service providers. Firebase registers each installation when the app starts,
  so the ID is Required. A friend-request push carries the sender's name and maybe a book title through Google.
- **Analytics only on the crash/diagnostics rows.** Reading data is used to run the app,
  not analysed in aggregate (owner, 2026-10-06), so App interactions carries no Analytics
  purpose. Crash logs and performance traces are, in Play's own taxonomy, data "about how
  the app performs" — that is the Analytics purpose, and over-declaring a purpose is safe.
  (Web has GA behind a consent banner; this form is for the app.)
- **No Approximate location.** IPs feed rate limits and logs, never a location.

**Data deletion** — Yes. Play allows keeping some data for a stated time; the delete page
(`deleteAccount.retentionBody`) states it: backups ~90 days (restic `--keep-monthly 3`),
caches 30 days, nginx access logs 14 days (server logrotate `rotate 14`, query strings not
logged), Sentry's own retention, AI request records with no account link.

This table changes if the app ever gains an analytics SDK (it has none now),
Apple sign-in on Android, or a new outside recipient of reader text.

## Privacy policy

Text lives in **one** file, `packages/shared/src/i18n/en.json` → `privacy.*`, `terms.*`,
because Play requires the in-app policy and the policy at the listed URL to say the same
thing. Web's `apps/web/src/locales/en.json` is an overlay and may not shadow those
namespaces — `apps/web/src/locales/__tests__/legalShadow.test.ts` fails if it does.
`packages/shared/src/i18n/legalContent.test.ts` checks the third-party processors are
still named and the retention answer is still stated.

Section **order** lives in `packages/shared/src/legal/sections.ts`; the web page maps over
it (the Android shell shows the same page). Adding a section is one entry plus the strings.

Bump `privacy.updated` / `terms.updated` whenever the text changes materially, and
update the Data Safety table above in the same commit.

## Crash reporting

The shell reports through the web bundle's `@sentry/react` (`apps/web/src/lib/sentry.ts`), with the tag
`service: android`. The release workflow sets `VITE_SENTRY_DSN` from the repo variable `ANDROID_SENTRY_DSN`. Without
it, and in a debug build, nothing is sent. A DSN in a client app is public by design, so it is a variable, not a
secret. The web scrubber (`beforeSend`) removes breadcrumbs, request headers and query, and secrets. Keep the crash
data *not linked to identity* on the Data Safety form.

## Release checklist

1. CI is green on the commit, including the `android` job.
2. Permission check (see "Permissions").
3. Change `versionName` in `apps/android/android/app/build.gradle` when the user-facing version changes.
4. Bump `privacy.updated` if the policy text moved; update Data Safety the same day.
5. Run `android-release.yml` with `upload=true` (track `internal`) and test the build on a device.
6. Read the **pre-launch report**: a free crawl on about 10 real devices.
7. Run `android-release.yml` with `upload=true -f track=production`. It goes to every user at 100%.
8. If `ANDROID_SENTRY_DSN` is set: confirm a test event with the tag `service: android` arrives.
