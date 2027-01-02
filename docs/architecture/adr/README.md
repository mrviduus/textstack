# Architecture decision records

An ADR records one decision that the design depends on: the context, the decision, and the consequences. We never rewrite an accepted ADR. When a decision changes, a new ADR or a dated note records the change, and the status line tells the reader.

| Number | Title | Status | Date |
|--------|-------|--------|------|
| 0001 | [Audience-based multisite](0001-audience-based-multisite.md) | Superseded by ADR-007 (single domain) | — |
| 001 | [Storage via host bind mounts](001-storage-bind-mounts.md) | Accepted | 2024-12 |
| 002 | [Google OAuth only](002-google-auth-only.md) | Historical | 2024-12 |
| 003 | [Work/Edition data model](003-work-edition-model.md) | Historical | 2024-12 |
| 004 | [PostgreSQL full-text search](004-postgres-fts.md) | Historical | 2024-12 |
| 005 | [Multisite via host resolution](005-multisite-resolution.md) | Superseded by ADR-007 (single domain) | 2024-12 |
| 006 | [Modular monolith architecture](006-modular-monolith.md) | Accepted | 2024-12 |
| 007 | [Single domain consolidation](007-single-domain-consolidation.md) | Accepted | 2025-01 |
| 007 | [Production deployment guide](007-single-domain-consolidation-deploy.md) (a runbook) | Historical | — |
| 007 | [Reader auto-save strategy](ADR-007-reader-autosave.md) | Accepted | 2026-01-19 |
| 010 | [SEO backfill automation](ADR-010-seo-backfill-automation.md) | Historical | 2026-04-14 |
| 011 | [Mobile reader: progress tracking](ADR-011-mobile-reader-progress-architecture.md) | Historical | 2026-05-23 |
| 012 | [PDF books: original-first display, lazy parse](ADR-012-pdf-original-first-lazy-parse.md) | Superseded by ADR-033 | 2026-07-10 |
| 013 | [Reader position model](ADR-013-reader-position-model.md) | Accepted | 2026-08-27 |
| 014 | [Anonymous guest sessions](ADR-014-guest-sessions.md) | Accepted | 2026-09-06 |
| 015 | [The reading position is a place in the text](ADR-015-reader-position-is-logical.md) | Accepted | 2026-09-07 |
| 016 | [A chapter review lives inside the chapter's `BookInsight`](ADR-016-chapter-review-lives-in-book-insight.md) | Historical | 2026-09-28 |
| 017 | [Our own OAuth authorization server for the MCP endpoint](ADR-017-mcp-oauth-authorization-server.md) | Accepted | 2026-09-29 |
| 018 | [Re-ingestion updates chapters in place](ADR-018-reingest-updates-chapters-in-place.md) | Historical | 2026-10-05 |
| 019 | [Reader position: shared rules, not a shared state machine](ADR-019-reader-position-rules.md) | Accepted | 2026-10-05 |
| 020 | [Build once on GitHub, deploy many by digest](ADR-020-build-once-deploy-by-digest.md) | Accepted | 2026-10-06 |
| 021 | [Migrations are owned by the migrator](ADR-021-migrations-owned-by-the-migrator.md) | Accepted (mechanics superseded by ADR-026) | 2026-10-07 |
| 022 | [One consumer per queue](ADR-022-one-consumer-per-queue.md) | Accepted | 2026-10-07 |
| 023 | [Api and Worker are single-instance; no fire-and-forget](ADR-023-single-instance-no-fire-and-forget.md) | Accepted | 2026-10-07 |
| 024 | [Auth fails closed by path](ADR-024-auth-fails-closed-by-path.md) | Accepted | 2026-10-07 |
| 025 | [The reader is one engine package](ADR-025-reader-engine-package.md) | Superseded by ADR-032 | 2026-10-08 |
| 026 | [SQL-first migrations](ADR-026-sql-first-migrations.md) | Accepted | 2026-10-26 |
| 027 | [Retire the public catalog](ADR-027-retire-public-catalog.md) | Done | 2026-10-28 |
| 028 | [Dapper and repositories](ADR-028-dapper-and-repositories.md) | Accepted | 2026-10-26 |
| 029 | [foliate-js renders V2 EPUBs](ADR-029-foliate-for-v2-epub.md) | Accepted | 2026-10-30 |
| 030 | [Two databases, one cutover](ADR-030-two-databases-one-cutover.md) | Done | 2026-10-30 |
| 031 | [V2 schema: textstack_v2](ADR-031-v2-schema.md) | Accepted | 2026-10-30 |
| 032 | [One reader engine: a fork of foliate-js](ADR-032-one-engine-foliate-fork.md) | Accepted | 2026-11-07 |
| 033 | [The client is the only parser](ADR-033-client-is-the-only-parser.md) | Accepted, amended by ADR-043 | 2026-11-17 |
| 034 | [Modular monolith, enforced by architecture tests](ADR-034-architecture-tests.md) | Accepted | 2026-11-22 |
| 035 | [One UI codebase: the web app in an Android shell](ADR-035-one-ui-web-app-in-android-shell.md) | Accepted | 2026-11-27 |
| 036 | [Friends and book grants](ADR-036-friends-and-book-grants.md) | Accepted | 2026-12-03 |
| 037 | [Android live updates](ADR-037-android-live-updates.md) | Accepted | 2026-12-03 |
| 038 | [One sessions table for every credential](ADR-038-one-sessions-table.md) | Accepted | 2026-12-03 |
| 039 | [Domain schemas in textstack_v2](ADR-039-domain-schemas.md) | Accepted | 2026-12-04 |
| 040 | [Question cards of the reader](ADR-040-question-cards.md) | Accepted | 2026-12-24 |
| 041 | [Public profiles by link](ADR-041-public-profiles.md) | Accepted | 2026-12-30 |
| 042 | [A link that opens the book](ADR-042-book-links.md) | Accepted | 2027-01-01 |
| 043 | [The assistant reads a chapter from the stored EPUB](ADR-043-assistant-reads-epub-chapters.md) | Accepted | 2027-01-01 |

The date is the date of the decision, from the file. "—" means that the file gives no date.

## Statuses

- **Proposed**: the ADR is written, but nobody decided it yet.
- **Accepted**: the decision is in force. Dated notes under the status can name parts that later ADRs changed.
- **Done**: a one-time plan that the team carried out. Its result is in force.
- **Superseded by ADR-NNN**: a later ADR replaced the decision.
- **Historical**: the decision no longer holds. Its subject was removed, or later work overtook it. A note under the status tells what removed it. Read the ADR as history.

The docs site reads the Status column of the table above. It lists the Accepted and Done ADRs under "Decisions", and the others under "History".

## Numbers

The numbers are not clean, and the file names stay as they are. Code comments, issues and old pull requests link to them.

- `0001-audience-based-multisite.md` and `001-storage-bind-mounts.md` are two different ADRs.
- Three files have the number 007: `007-single-domain-consolidation.md`, `007-single-domain-consolidation-deploy.md` (its runbook) and `ADR-007-reader-autosave.md` (not related).
- No ADR has the number 008 or 009.
- Older names start with `NNN-`; newer names start with `ADR-NNN-`.

The next number is 044. A new file is named `ADR-NNN-short-name.md`. Add a row for the new ADR to the table in this file. `node tools/checks/check-adr-index.mjs` fails when an ADR is not in this index or has no status line.
