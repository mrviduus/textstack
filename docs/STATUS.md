# Status

**Last updated: 2026-11-30.** Where the project is *now*: what is live, half-finished, known-broken or deliberately not done. What the product does: [`docs/README.md`](README.md). What changed and when: [the changelog page](https://textstack.app/en/changelog) (merged PRs by week); before #1220, [`CHANGELOG.md`](../CHANGELOG.md) and [`changelog-archive/`](https://github.com/mrviduus/textstack/tree/f465e6b0afa9fa5df1cc1cc8ca816f1cd22f9e74/docs/internal/changelog-archive). Closed items are deleted from here, not struck through; git history keeps them.

> **Keeping it honest:** a PR that finishes a line here deletes or moves that line in the same PR. New open items go to [GitHub issues](https://github.com/mrviduus/textstack/issues) with a label; the items below move to an issue when someone touches them.

---

## Shipped and live

TextStack is a personal library: you upload your own books and read them. The public catalog, its SEO pages and the SSG are gone (M6, 2026-11-17).

| Area | State |
|---|---|
| **Reader** (web + Android) | One reader: our foliate-js fork in a sandboxed page ([ADR-029](architecture/adr/ADR-029-foliate-for-v2-epub.md), [ADR-032](architecture/adr/ADR-032-one-engine-foliate-fork.md)), built by `packages/reader/src/build.mjs`. EPUB, MOBI, AZW3, FB2, CBZ and PDF; highlights, notes, bookmarks, search in the book, TTS, saved-word marks, Discuss this chapter. On Android the book opens from the device, offline. iOS has no app. `packages/reader-engine` is deleted ([ADR-025](architecture/adr/ADR-025-reader-engine-package.md) Superseded). |
| **Data** | One Postgres database, `textstack_v2` ([ADR-030](architecture/adr/ADR-030-two-databases-one-cutover.md) Done, schema [ADR-031](architecture/adr/ADR-031-v2-schema.md)); Dapper only, no EF Core ([ADR-028](architecture/adr/ADR-028-dapper-and-repositories.md)); one SQL ledger in `database/` run by the `migrator` service ([ADR-026](architecture/adr/ADR-026-sql-first-migrations.md), [ADR-021](architecture/adr/ADR-021-migrations-owned-by-the-migrator.md)). Book bytes on their own volume (`data/library`). The server keeps no book text: the client is the only parser ([ADR-033](architecture/adr/ADR-033-client-is-the-only-parser.md)); `book_chapters` and `ingestion_jobs` are dropped. The legacy database was dropped 2026-11-17 after a verified archive restore ([archive](internal/ops/backup.md#the-legacy-archive-pre-v2)). |
| **Sync** | `/me/v2/*`: revision + `operation_id` per write, change feeds, file sync in parts ([`v2-sync-protocol.md`](internal/v2-sync-protocol.md)). |
| **Security & ops** | All P0/P1 items of the [architecture review 2026-10](https://github.com/mrviduus/textstack/blob/f465e6b0afa9fa5df1cc1cc8ca816f1cd22f9e74/docs/internal/architecture/review-2026-10/00-summary.md) fixed. `/me` and `/internal` fail closed by path ([ADR-024](architecture/adr/ADR-024-auth-fails-closed-by-path.md)); every ungated route is in `tests/TextStack.UnitTests/Routes/routes.public.txt`. Catalog URLs answer `410 Gone` from nginx (M6 D1). |
| **Backups** | Nightly `textstack_v2` dump + storage and library to Cloudflare R2 (restic), monthly restore drill. [`backup.md`](internal/ops/backup.md). The legacy archive (`pre-v2-cutover`) is kept outside restic and on the owner's Mac. |
| **AI platform** | Translate and Explain on OpenAI. The conversation happens in the reader's own assistant. |
| **Assistant handoff (MCP)** | 25 tools (`backend/src/Contracts/Mcp/McpManifest.cs`) over stdio + streamable HTTP, all on `/me/v2`; OAuth sign-in ([ADR-017](architecture/adr/ADR-017-mcp-oauth-authorization-server.md)) or connect key. The catalog and retired tools went at M6 (D6, NuGet 2.0.0). [`mcp.md`](reference/mcp.md). |
| **Observability** | Sentry on API, Worker, MCP server, the web app and the Android shell (tag `service: android`); OpenTelemetry → Aspire locally only. [`delivery.md`](internal/ops/delivery.md#observability). |
| **Entitlements & guests** | `UserTier { Guest, Free, Supporter, Staff }`, config-driven quotas; guests get a real server session that registering promotes in place ([ADR-014](architecture/adr/ADR-014-guest-sessions.md)). |
| **Android** | **In production on Google Play** since 2026-11-30 (1.2.0, version code 106): the Android shell (`apps/android`, Capacitor) around the android build of the web app ([ADR-035](architecture/adr/ADR-035-one-ui-web-app-in-android-shell.md)). Releases are manual (`android-release.yml`). Live updates (#1762): every deploy publishes a new signed bundle (`images.yml`, `apps/android/scripts/publish-bundle.mjs`), and an APK with the public key takes it at the next cold start; a native change needs a `nativeLevel` raise and a Play release. Runbook: [`play-store-release.md`](internal/ops/play-store-release.md). |
| **Admin** | `apps/admin` at textstack.dev is a shell: login and an empty home (M6 D2). Knobs are edited by SQL. |
| **Delivery** | Build once on GitHub, deploy by digest ([ADR-020](architecture/adr/ADR-020-build-once-deploy-by-digest.md), [`delivery.md`](internal/ops/delivery.md)); secret-scanned images; fatal pre-deploy dump; pinned actions. One Node version in `.nvmrc`, one pnpm workspace with a version catalog, weekly dependency refresh PR. |

## V2 — done

The V2 program ([#1013](https://github.com/mrviduus/textstack/issues/1013)) finished on 2026-11-17: M5, the switch, and M6, legacy retirement, the same day ([plan](internal/v2/m6-deletion-plan.md); the legacy archive: [backup.md](internal/ops/backup.md#the-legacy-archive-pre-v2)). The plan and its audits are kept as history ([`v2-plan.md`](internal/v2/v2-plan.md), [`architecture/v2.md`](internal/v2/v2-overview.md)). Post-M6 text cleanup (wave 20, #1420–#1422): comments, docs, skills and agents describe the V2-only system.

## In flight

**Focus (owner, 2026-12-13): numbers for marketing.** The admin app gets aggregate stats from our own tables, and the owner's Telegram gets a message for each new account. Order: the Telegram message, the stats API, the stats page, then where a reader came from (UTM and referrer on the user row). OpenTelemetry stays off in production.

- **Book page:** show saved conversations (MCP checkpoints) — [#1405](https://github.com/mrviduus/textstack/issues/1405).
- **Delivery, owner steps (ADR-020):** repo settings (require actions pinned to a full SHA, allowed actions = GitHub + verified + listed, turn off "Actions can approve PRs", delete the unused `CLAUDE_CODE_OAUTH_TOKEN` secret, enable non-provider secret patterns). Making the `android` CI job (it replaced `mobile`) a required check.
- **Two-audience onboarding** ("I work in tech" / "I'm learning English"), planned, not started. [Plan](https://github.com/mrviduus/textstack/blob/f465e6b0afa9fa5df1cc1cc8ca816f1cd22f9e74/docs/internal/marketing/onboarding-consilium-2026-10-08.md).
- **Article:** Sentry write-up, draft on vasyl.blog; needs edits, image, publish, then a DEV cross-post.
- **One UI codebase** ([ADR-035](architecture/adr/ADR-035-one-ui-web-app-in-android-shell.md), #1329): phases D0–D4 are #1641–#1645. The Android shell is in Play production since 2026-11-30 (#1644). The Expo app (`apps/mobile`) is deleted (#1645).

## Known-broken / open follow-ups

Each is a real defect, known and not yet fixed.

**Server and ops**
- **`/internal` trusts a forwarded address from the home LAN** (ADR-024): `ForwardedHeaders` trusts `X-Forwarded-For` from 192.168/16. nginx refuses it from outside.
- **Six user routes live outside `/me`** and rely on their handler's check: `GET /auth/me`, `POST /auth/device/approve|deny`, `POST /oauth/authorize/approve|deny`, `GET /oauth/token-status`. No plan to move them.
- **GitHub scheduled backups run hours late** (`backup.yml` cron 03:00 UTC started 10:12 on 2026-10-05). Consider triggering from the server's cron, GitHub schedule as a fallback.
- **Server hygiene:** three `.env.bak*` files with live secrets; the server's `node_modules` does not match the lockfile.
- **Review 2026-10 P2 still open:** #16 background services inside the API, #18 auth opt-in per endpoint, #19 admin API on the public host / no audit log, #26 (GDPR delete leaves caches and backups; LLM traces carry no user id and lose their text, error included, after 30 days).
- **Dependency advisories with no fix to apply** are listed in `KNOWN` in `tools/checks/check-advisories.mjs`.
- **Play Console** (#916): the feature graphic and one screenshot still show "Ask this book".

**Product**
- **Web has no service worker,** so nothing is real offline in a fresh tab.
- **A new user is shown nothing that explains the app** (`onboarding/language` only asks the native language; guests are not asked).
- **iOS Universal Links were never configured**, and iOS has no app.
- **Login answers 500, not 401,** when a stored password hash is malformed (BCrypt throws); only reachable with bad data.
- **`ReviewCardDto.reviewMode` is a dead field** (`packages/shared/src/types/api.ts`).
- **`t()` has no plural rules;** `plural()` in `packages/shared` handles English one-vs-many in code.

## Under discussion (no decision)

Nothing open.

## Deliberately not doing

Recorded so they stop being re-proposed:

- **Z-Library integration.**
- **Billing / Stripe / tier upgrade from the UI.** Tiers exist; monetization does not.
- **Python anywhere.**
- **Audiobooks.** A recurring per-book narration cost against a product whose thesis is reading; TTS already reads any selection aloud.
- **A bot that merges its own dependency updates.** A merge deploys production; the rest of the constraints are why nothing merges itself.
- **Majors, applied automatically.** `deps-refresh.yml` raises patch and minor in the catalog and reports majors without touching them.
- **Paging for a big library (for now).** The library is the full sync feed, kept on the phone. On the Android emulator it is slow from 500 books: scrolling about 200ms per frame, a filter 2 to 2.6 seconds. `content-visibility: auto` on the rows gave no gain. Look again when a reader has a library that big (owner, 2026-12-18).
- **A public catalog.** Retired at M6 ([ADR-027](architecture/adr/ADR-027-retire-public-catalog.md), #992).
