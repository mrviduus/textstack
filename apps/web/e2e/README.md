# The scenarios (e2e)

A scenario is one journey of a reader, written as Given / When / Then steps in the words of
[the glossary](../../../docs/glossary.md). Each scenario is a Playwright test. The same test runs on two targets:

- **`android`**: the real Android app on an emulator or a phone. Playwright drives the app's WebView.
- **`web`**: the web app in Chromium.

Android comes first: a scenario is done when it passes on the Android app, then on the web.

The list of scenarios, with every step: [docs/stories/scenarios.md](../../../docs/stories/scenarios.md).
A script makes that page from the specs.

## Run from VS Code

This is the main way. You need no terminal: a run starts what is not ready.

**Install once**

1. Docker Desktop, and start it.
2. Android Studio, with one emulator in its Device Manager. The run uses `Pixel_7_Pro`, or the first emulator
   of the list (`E2E_AVD` names another one).
3. In the repository root: `pnpm install`, then `cp .env.example .env`, then
   `pnpm -C apps/web exec playwright install chromium`. The Android target needs Chromium too: the second
   device of a reader is a browser.
4. The VS Code extension **Playwright Test for VSCode** (`ms-playwright.playwright`).

**Run a scenario**

1. Open the **Testing** view. The scenarios are under **Playwright**, in `specs/<area>/`.
2. Click **Debug Test** (the bug icon) beside a scenario.
3. The run stops before each step, on the line of the step: `await step('When …')`.
4. Press **Continue** (F5). The app does the step: look at the emulator window. The run stops at the next step.

**Run Test** (the triangle) runs the scenario with no stops.

**What a run starts by itself**

| Thing | When | How long |
|-------|------|----------|
| The API and the database (`make e2e-stack`) | At each run | Some minutes the first time (Docker builds the images). Then about 3 seconds. |
| The emulator | When no Android device is connected | About 1 minute |
| The e2e build of the app | When the code of the app changed after the last build | Some minutes. With no change: about 1 second. |

The **Test Results** panel shows the output of these steps. The first run of a new checkout takes about
10 minutes. Do not stop it: the next run starts in seconds.

**The two targets**

The **Playwright** section at the bottom of the Testing view has a list of projects. `android` is on at the
start. Put a check mark at `web` to run the same scenarios in Chromium. In a web run, look at the browser window.

**If a run does not start**

The error text says what to do. The usual causes: Docker is not running, the file `.env` is absent, another
program uses port 8080, or Android Studio has no emulator. To build and install the app again with no check:
`pnpm e2e:android:setup --force`.

**How the stops work.** `step-stops.cjs` puts a `debugger` statement before each step when a debugger runs
the scenario. It uses the same hook as the extension. If a later Playwright has no such hook, put a breakpoint
on the first step and press **Step Over** (F10) for each step.

## Run from a terminal

All commands run from the repository root. Both targets use the API on this computer. No scenario touches
production: the Android target uses its own build of the app (`app.textstack.mobile.e2e`), which talks to
`localhost` only, and a run stops if the installed app has another API address.

```bash
pnpm e2e:android                  # all scenarios on the Android app
pnpm e2e:web                      # all scenarios in Chromium

pnpm e2e:report                   # the last run: each step, with a trace
```

One scenario: add a part of its file name, for example `pnpm e2e:android specs/reading/add-a-book`.

A run from a terminal starts the same things by itself. The two commands of the setup are still there:
`make e2e-stack` (the API) and `pnpm e2e:android:setup` (the emulator and the app).

For a phone, connect it with USB debugging on. The e2e app installs beside the Play app. With more than one
device, `ANDROID_SERIAL` names the device.

The push scenario (`friend-request-push`) needs Firebase. Put `google-services.json` in
`apps/android/android/app/` (Firebase console, project settings), and put `FCM_SERVICE_ACCOUNT_JSON` (the service
account key in base64) in `.env`. Then build the e2e app again (`pnpm e2e:android:setup --force`) and start the stack
again. With no `google-services.json`, the scenario does not run.

The API is at `http://localhost:8080`. For another port, set `API_URL` for every command, and start that stack
yourself: the run starts only the stack of the default address.

### See each step with the Playwright Inspector

```bash
pnpm e2e:android:debug specs/reading/add-a-book
pnpm e2e:web:debug specs/reading/add-a-book
```

The scenario stops before each step. The terminal prints the step, and the Playwright Inspector opens.
Press **Resume** in the Inspector to run the step, and look at the app: the emulator window for Android, the
browser window for the web.

In a scenario with a second device, the Inspector belongs to the first device. Resume there, and look at the
second browser window.

To watch a run with no stops, give it a pause after each step: `E2E_SLOW=700 pnpm e2e:android`.

To take a picture of the screen after each step, give a folder: `E2E_SHOTS=/tmp/shots pnpm e2e:android`. The pictures of
the help pages (`docs/assets/help/`) come from such a run. A picture takes some time on Android, so a scenario that
waits for a short time can fail in this mode.

`pnpm e2e:web:ui` opens the Playwright UI mode for the web target.

## Write a scenario

A reader-visible feature starts here: write the scenario first, agree on its steps, then write the code.

1. One file for one scenario: `specs/<area>/<name>.spec.ts`. The areas are `reading`, `library`, `highlights`,
   `vocabulary`, `assistant` and `account`.
2. `test.describe('<Feature>')` names the feature. The test title is what the reader does:
   "Guest adds a book and reads the first page".
3. The test has the tag of its story (`docs/stories/index.md`): `{ tag: ['@story-1'] }`. A scenario for one
   target only has `@android` or `@web` too.
4. Every action and every check is in a step: `await step('When the guest adds a book file', async () => { … })`.
   A step title starts with Given, When, Then or And. It is a plain sentence in single quotes.
5. `step()` is called only in a spec. A helper in `support/` holds actions and locators, so the catalogue shows
   every step.
6. A spec has no platform branch. When the two targets differ, the difference is in a `support/` function.
7. Find a control by its role and its name, as a reader does. No test ids. The one exception is the text of the
   book, which is in frames that no role reaches (`support/readingScreen.ts`).
8. No fixed waits (one exception, stated in `support/device.ts`). Each scenario makes its own reader.
9. Then run `pnpm e2e:scenarios` (the catalogue) and `pnpm -C apps/web e2e:typecheck`.

CI runs `list-scenarios.mjs --check`: it fails when a rule is broken or when the catalogue is not current.

## Files

| File | Job |
|------|-----|
| `specs/` | The scenarios. |
| `support/test.ts` | `test` with the `page` of the target and `step`. |
| `support/device.ts` | The Android device, through `adb`: reset, restart, network off and on. |
| `support/run.ts` | Runs a command of the setup and shows its output. |
| `support/account.ts`, `library.ts`, `readingScreen.ts` | What a reader does, as functions. |
| `support/bundle.ts`, `bundleServer.ts` | The live updates: a signed test bundle of the Android app, served at the app's `localhost:8090`. |
| `support/fakes.ts` | The answers of the services outside TextStack: the translation service, the assistant. |
| `list-scenarios.mjs` | The catalogue and the rule check. |
| `global-setup.ts` | Starts the stack on a developer's computer. |
| `android-setup.mjs` | Makes a device ready: the emulator, the e2e app. An Android run calls it. |
| `step-stops.cjs` | The stop before each step under a debugger. |
| `fixtures/live-update-test.*.pem` | The test key of the live update bundles. A test key only: the e2e app has its public half. |
| `fixtures/v2-sync.epub` | The book of the scenarios. `packages/reader` reads it too (`prodCsp.check.mjs`). |

## What CI runs

The `e2e` job runs the `web` target on each pull request. The Android target runs every night on `main`, and on demand, in `.github/workflows/e2e-android.yml` (an emulator, API 35, x86_64): `gh workflow run e2e-android.yml`. A failure is a red run; its Playwright report is an artifact of the run.
