# The scenarios (e2e)

A scenario is one journey of a reader, written as Given / When / Then steps in the words of
[the glossary](../../../docs/glossary.md). Each scenario is a Playwright test. The same test runs on two targets:

- **`android`**: the real Android app on an emulator or a phone. Playwright drives the app's WebView.
- **`web`**: the web app in Chromium.

Android comes first: a scenario is done when it passes on the Android app, then on the web.

The list of scenarios, with every step: [docs/stories/scenarios.md](../../../docs/stories/scenarios.md).
A script makes that page from the specs.

## Run

All commands run from the repository root. Both targets use the API on this computer. No scenario touches
production: the Android target uses its own build of the app (`app.textstack.mobile.e2e`), which talks to
`localhost` only, and a run stops if the installed app has another API address.

```bash
make e2e-stack                    # the API, with the test sign-in and rate limits that a run does not reach

pnpm e2e:android:setup            # once, and after a change of the app: emulator, e2e build, install
pnpm e2e:android                  # all scenarios on the Android app
pnpm e2e:web                      # all scenarios in Chromium

pnpm e2e:report                   # the last run: each step, with a trace
```

One scenario: add a part of its file name, for example `pnpm e2e:android specs/reading/add-a-book`.

`pnpm e2e:android:setup` starts the emulator `Pixel_7_Pro` when no device is connected (`E2E_AVD` names
another one). For a phone, connect it with USB debugging on. The e2e app installs beside the Play app.

The API is at `http://localhost:8080`. For another port, set `API_URL` for every command.

## See each step in the app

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
| `support/account.ts`, `library.ts`, `readingScreen.ts` | What a reader does, as functions. |
| `support/fakes.ts` | The answers of the services outside TextStack: the translation service, the assistant. |
| `list-scenarios.mjs` | The catalogue and the rule check. |
| `android-setup.mjs` | Makes a device ready. |
| `fixtures/v2-sync.epub` | The book of the scenarios. `packages/reader` reads it too (`prodCsp.check.mjs`). |

## What CI runs

The `e2e` job runs the `web` target. The Android target runs on a developer's computer.
