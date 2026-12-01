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

- **There is no OTA.** An Android change reaches users only through a new run. Play has no rollback: the fix is a
  new run.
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
| Account creation methods | Username and password; OAuth (Google). The Android shell's social login is Google only (`apps/android/capacitor.config.json`), so Apple is not on the Android form |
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
| Device or other IDs (Sentry installation ID, Expo update client ID) | Yes | No | Required | App functionality, Analytics |

Why:
- **User IDs and App interactions are Required.** Opening any book on mobile mints a guest
  account (`SessionGate`), so reading always creates an ID and syncs progress.
- **Files and docs / Other UGC → Shared: Yes**, for two recipients we have no contract with:
  Microsoft's consumer Edge read-aloud endpoint (`EdgeTtsClient.cs`) gets passages, words
  and saved sentences; Open Library gets upload titles and authors. OpenAI (translate,
  explain, tutor, and every upload's title + author + first 600 characters of chapter one)
  is disclosed in the policy and not relied on as a service provider under a signed DPA —
  these rows say Yes either way.
- **Crash logs, Diagnostics, Device IDs → Shared: No.** Sentry and Expo are service
  providers.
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

This table changes if the app ever gains an analytics SDK (the Expo app had none), a push token (reminders are local notifications only),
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
