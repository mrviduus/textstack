# Tests

CI runs every test. This page says which tests there are, how to run them, and where a new test goes.
What CI runs is in `.github/workflows/ci.yml`.

## Scenarios first

A feature that a reader can see starts as a **scenario**: one journey of a reader, written as Given / When / Then
steps in the words of [the glossary](../glossary.md).

1. Write the scenario, with the tag of its [story](../stories/index.md). Agree on its steps.
2. Write the code.
3. The work is done when the scenario passes on the Android app, then on the web app.

[The scenarios](../stories/scenarios.md) lists every scenario and its steps. A script makes that page from
the test code.

## The layers

| Layer | Tool | What it covers |
|-------|------|----------------|
| Scenarios (e2e) | Playwright, on the Android app and the web app | The journeys of a reader, end to end |
| Web unit tests | Vitest | Functions, hooks and component logic of `apps/web` and `packages/` |
| Reader checks | Node scripts with Chromium | The reader frame: sandbox, book formats, the production CSP |
| Backend unit tests | xUnit v3 | Domain and service logic, the architecture rules, the route list |
| Persistence tests | xUnit v3, Testcontainers | The Dapper repositories on a real Postgres |
| Integration tests | xUnit v3, a running API | The API over HTTP |

## Run the scenarios

The full guide is [apps/web/e2e/README.md](../../apps/web/e2e/README.md). In short:

In VS Code, with the Playwright extension: open the Testing view and click **Debug Test** beside a scenario.
The run starts the API, the emulator and the e2e build of the app when they are not ready. It stops before each
step. Press Continue (F5), and look at the app.

From a terminal:

```bash
pnpm e2e:android         # all scenarios on the Android app
pnpm e2e:web             # all scenarios in Chromium
pnpm e2e:android:debug specs/reading/add-a-book   # step by step, with the Playwright Inspector
```

The Android target uses its own build of the app (`app.textstack.mobile.e2e`). It talks to the API on your
computer only. It installs beside the Play app.

## Run the other tests

```bash
# Backend
dotnet test                                    # all (not the load tests)
dotnet test tests/TextStack.UnitTests
dotnet test tests/TextStack.Persistence.Tests  # needs Docker
dotnet test tests/TextStack.IntegrationTests   # needs the API on :8080; set API_URL for another address
dotnet test --filter "Name~YourTestName"       # one test

# Web
pnpm -C apps/web test
pnpm -C apps/web test:watch
```

The integration tests go over the production rate limits. `CLAUDE.md` ("Running the integration suite
locally") gives the limits to set.

## Where a new test goes

- A journey of a reader: a scenario in `apps/web/e2e/specs/<area>/`.
- A function, a hook, or component logic: a `.test.ts(x)` file in the same folder as the source.
- Domain or service logic in .NET: `tests/TextStack.UnitTests/`.
- SQL of a repository: `tests/TextStack.Persistence.Tests/`.
- An API route: `tests/TextStack.IntegrationTests/`.

A test tells a story of the domain. The name of a .NET test is `{Method}_{Scenario}_{Expected}`.

```
tests/
  TextStack.UnitTests/           # pure logic, no database
  TextStack.IntegrationTests/    # the API over HTTP, against a running server
  TextStack.Persistence.Tests/   # Dapper repositories, Testcontainers Postgres
  TextStack.AiEvals/             # eval runners on fake LLMs; live evals skip with no OPENAI_API_KEY
  TextStack.Ai.Mcp.Tests/        # MCP over the wire (loopback)
```

The results of the live evaluations are in [`docs/internal/evals/`](../internal/evals/2026-12-25-reader-quality.md).
