# ADR-031 — V2 schema: textstack_v2

**Status:** Accepted (in force since the V2 cutover, 2026-11-17) · **Date:** 2026-10-30 (decisions appended 2026-10-30) · **Plan:** [v2-plan.md](../../internal/v2/v2-plan.md) §4 · **Builds on:** [ADR-030](ADR-030-two-databases-one-cutover.md), ADR-026, ADR-028 · **Keeps:** ADR-014 (guest sessions), ADR-016 (chapter review in book_insight) · **Adopts:** [v2-library-draft.sql](../../internal/v2/v2-library-draft.sql) with the deltas below · **Amended by:** [ADR-032](ADR-032-one-engine-foliate-fork.md) (`book_files.format`); M6 D8 (transitional tables kept, below); [ADR-033](ADR-033-client-is-the-only-parser.md) (`book_chapters` and `ingestion_jobs` dropped; `book_files.toc` written by the client); [ADR-038](ADR-038-one-sessions-table.md) (identity is `users` + `sessions`; 13 tables after 0032); [ADR-039](ADR-039-domain-schemas.md) (the tables are in 6 domain schemas, not `public`, since 0033)

## Context

ADR-030 put V2 in its own database, `textstack_v2`, whose `0000_baseline` *is* the schema. This ADR
says what that baseline contains and what happens to each of the 58 live legacy tables
([data-model.md](../data-model.md)).

The nine-table [draft](../../internal/v2/v2-library-draft.sql) (books, files, reading state, annotations,
vocabulary ×3, shares, checkpoints) was executed on PostgreSQL 16.15 with generated fixtures:
32 checks passed after its provenance FKs were made `DEFERRABLE INITIALLY DEFERRED`
([v2-schema-validation.md](../../internal/v2/v2-schema-validation.md)). It deliberately left out auth, insights,
sessions, operations and server chapters; this ADR adds them.

Owner decisions this schema encodes (plan §1.3): **D5** catalog books a user touched become V2
`books` rows with no file, positions reset; **D6** of the optional features only vocabulary
(words, examples, reviews) survives; **D7** `admin_users`/`admin_refresh_tokens` fold into
`users.role`, `models`/`model_promotions` become configuration, `eval_runs`/`llm_traces`/`agent_run`
stay. Defaults taken from the plan's recommendations: **Q2** accept a transitional `book_chapters`
with a written sunset; **Q3** retire collections; **Q5** keep guest sessions (ADR-014); **Q6** keep
`admin_settings`. Since #1777 the two admin session lifetimes are configuration (`Admin:*`); migration
`0021` drops the table.

## Decision — schema rules (`database/v2/README.md`)

1. **One table, one owner module, one lifecycle** — the table's `COMMENT` names both.
2. **Ownership in the key.** Every user-owned table has `user_id`; references are composite
   `(user_id, …)` FKs, so a row cannot point at another user's row. Queries still filter `user_id`
   (ADR-028 §5).
3. **Client-generated UUIDs**; the server never renumbers.
4. **Soft removal only where the product needs it**: `books.removed_at`, `annotations.deleted_at`,
   `vocabulary_words.deleted_at`. Everything else hard-deletes.
5. **Idempotency on every replayable write**: `operation_id` unique per user; `revision` guards
   last-writer-wins (stale → 409).
6. **Locators are envelopes** `{"version":1,"scheme":…,"value":…}` (schemes below; `epub-cfi` adds
   `quote`). SQL checks the shape; the application validates the content.
7. **Enums are `text` + CHECK; times are `timestamptz`.** `created_at`/`updated_at` are set by the
   repository — no triggers.
8. **No JSON for anything queried by.** JSON only for opaque client payloads (locators, checkpoint
   sections, `book_insight.review_json`, `books.origin`).
9. **Account deletion = `DELETE FROM users` cascading.** Provenance FKs are
   `DEFERRABLE INITIALLY DEFERRED`; tests end with `SET CONSTRAINTS ALL IMMEDIATE`.
   (#1089, 2026-11-02) The provenance FKs stay `DEFERRABLE INITIALLY DEFERRED`, and the account delete is
   never run under immediate constraints: a test that composes deletes runs `SET CONSTRAINTS ALL
   IMMEDIATE` after all deletes, before commit.
10. **`database/v2/migrations/0000_baseline.up.sql` reads top to bottom**, grouped by module, each
    table preceded by a 1–3 line comment. `data-model.md` mirrors it. No `site_id` anywhere (ADR-007).
11. **Text sorts by ICU, not by the host's glibc** (added 2026-10-30). The database is created from
    `template0` with `LOCALE_PROVIDER icu ICU_LOCALE 'und'`. The server default would let a base-image
    bump silently re-sort every text index — the legacy cluster has been in that state since its own
    initdb ([#1056](https://github.com/mrviduus/textstack/issues/1056),
    [postmortem](../../internal/incidents/2026-10-30-migrator-v2-took-down-the-api.md)). ICU's version travels
    with the image, which is digest-pinned and no longer bumped automatically, and `und` orders text
    exactly as the `en_US.utf8` it replaces. Changing this later is a dump and restore, which is why
    it is settled while V2 is empty.

## Decision — tables

**24 permanent + 2 transitional = 26** at baseline (plus the runner's `schema_migrations` and the
ETL's `migration_runs`, migrations `0003`/`0004`, dropped at M6.5 with the legacy database). After M6.5,
`\dt` lists the 24 (plan §10).
"Draft" = the table is in the validated draft; "legacy" = not in the draft, defined as the legacy
shape minus `site_id` plus the delta shown.

| Module | Table | A row is | Key / unique / FK essentials | Delta |
|---|---|---|---|---|
| Identity | `users` | an account: reader, guest (ADR-014) or staff | PK `id`; `email`, `google_subject`, `apple_subject`, `is_guest`, `tier`, `native_language` as legacy | legacy + **`role text NOT NULL DEFAULT 'reader' CHECK (role IN ('reader','admin'))`**; `admin_users` fold in by email (decided item 7) |
| | `user_refresh_tokens` | a session | FK `user_id` → `users` CASCADE; `token_hash`, `previous_token_hash` (reuse detection) | legacy; **admin sessions are rows here** (`admin_refresh_tokens` gone) |
| | `password_reset_tokens` | a reset code | FK `user_id` CASCADE | legacy |
| | `oauth_clients` | a registered MCP client (ADR-017) | PK `id`, unique `client_id` | legacy; not user-owned |
| | `oauth_authorization_requests` | a pending OAuth authorization | `user_id` nullable | legacy + **`user_id` real FK → `users` CASCADE** (legacy has none and survives account delete) |
| | `oauth_grants` | an MCP OAuth token pair | FK `user_id` CASCADE | legacy |
| | `device_authorizations` | a device-flow login attempt | `user_id` nullable FK CASCADE | legacy |
| | `mcp_access_keys` | a `tsk_…` connect key | FK `user_id` CASCADE; `key_hash` | legacy minus `site_id`; kept until explicitly retired |
| Library | `books` | a library entry | PK `id`, `UNIQUE (user_id, id)`; `removed_at`; `checkpoint_saving_enabled` | draft + **`origin jsonb NOT NULL`** (`{"kind":"upload"}` / `{"kind":"catalog","editionSlug":…}` / `{"kind":"clip","sourceUrl":…}`; hidden provenance) + **`cover_key text`** (relative key on the volume) + **`tags text[] NOT NULL DEFAULT '{}'`**, **`description text`**, **`genre text`**, **`published_year int`** (carried from `user_books`, decided item 3) |
| | `book_files` | an exact file version | FK `(user_id, book_id)` → `books`; `UNIQUE (user_id, book_id, id)`; one `is_current` per book (partial unique); `sha256` lowercase hex | draft + **`format CHECK (format IN ('epub','pdf','html'))`** (draft: epub only; 22+ PDF uploads exist; `html` = clips, decided item 1) + **`page_count int`**, **`toc jsonb`** (both nullable, from `user_books`); `server_storage_key` = relative path. A legacy file with null `sha256` is hashed from disk; a missing file means no row (decided item 2) |
| Reading | `reading_state` | the accepted state for one book | PK `(user_id, book_id)`; FK `(user_id, book_id, file_id)` → `book_files`; `revision`; frontier pair | draft; legacy `is_read`/`read_at` → `completed_at`; scroll-only legacy progress keeps its chapter (decided item 5) |
| | `reading_sessions` | a reading interval | FK `user_id` CASCADE; **`UNIQUE (user_id, client_session_id)`** | legacy reshaped: **`book_id` nullable** (deleted-book trail kept, still counted), replaces `edition_id`/`user_book_id`; `duration_seconds`, `words_read`, `start/end_percent` kept |
| Annotations | `annotations` | a highlight + note, or an unanchored quotation | FK `(user_id, book_id)` CASCADE; `(user_id, book_id, file_id)` deferred; `locator` requires `file_id` | draft |
| Vocabulary | `vocabulary_words` | one card per owner/language/word_key | `UNIQUE (user_id, language, word_key)` incl. tombstones; due index | draft — i.e. **no `embedding`, cluster, tutor, distractor or zipf columns** (D6), and no `total_reviews`/`correct_reviews` (derived from `vocabulary_reviews`). Case variants merge on `word_key`; `is_retired`/`retired_at` → `retired_at` (decided item 4, reversed by the owner 2026-10-30; see Amended) |
| | `vocabulary_examples` | a source sentence for a card | FK `(user_id, word_id)` CASCADE; `UNIQUE (user_id, operation_id)`; `book_title` snapshot | draft; migrated `payload_sha256` per decided item 4 |
| | `vocabulary_reviews` | one answer | FK `(user_id, word_id)` CASCADE; `UNIQUE (user_id, operation_id)` | draft; migrated `payload_sha256` per decided item 4 |
| Discussion | `shared_chapters` | an explicit, immutable chapter snapshot for MCP | `UNIQUE (user_id, book_id, id)`, `UNIQUE (user_id, operation_id)` | draft |
| | `discussion_checkpoints` | one saved stage of a discussion | `UNIQUE (user_id, operation_id)`; optional share link (deferred) | draft |
| | `book_insight` | an assistant conclusion or a chapter review (ADR-016) | one row per `(user_id, book_id, chapter_slug)` `NULLS NOT DISTINCT`; FK `(user_id, book_id)` → `books` CASCADE | legacy reshaped: **single `book_id`** replaces `edition_id`/`user_book_id` and `ck_book_insight_target`; `review_json` kept |
| | `review_question` | a self-check question with its SRS state | FK `book_insight_id` CASCADE; unique `(book_insight_id, prompt_hash)` | legacy minus `site_id` |
| Ops | `llm_traces` | one LLM call (cost, latency, scrubbed text) | `user_id` nullable, no FK (writers record none) | legacy |
| | `agent_run` | one agent run and its steps | `user_id` nullable FK CASCADE | legacy **minus `edition_id`** |
| | `eval_runs` | one eval score | — | legacy |
| | `admin_settings` | one runtime knob edited from the admin panel | PK `key` | legacy (Q6: kept; moving it to config makes every tweak a deploy). Since #1777 the two admin session lifetimes are configuration (`Admin:*`); migration `0021` drops the table |
| **Transitional** | `book_chapters` | a server-extracted chapter of one file version | `(id, user_id, book_id, file_id, chapter_key, chapter_number, title, html, plain_text, word_count, source_start_page, source_end_page, created_at)`; composite FK `(user_id, book_id, file_id)` → `book_files` CASCADE; `UNIQUE (user_id, file_id, chapter_key)` | from `user_chapters`, keyed by **file version**, not book. `chapter_key = COALESCE(slug, 'ch-' \|\| chapter_number)` (decided item 6). `chapter_number` orders, never displays |
| | `ingestion_jobs` | a server extraction job for one uploaded file | FK `(user_id, book_id, file_id)` → `book_files` CASCADE; `status text` CHECK | from `user_ingestion_jobs` (legacy `ingestion_jobs` is the catalog queue — name reused, see disposition) |

Both transitional tables carry this `COMMENT ON TABLE`: *"Transitional. Dropped at M6.4 once the V2
reader serves EPUB and PDF on all clients; see ADR-031."* They feed the legacy reader,
`get_my_chapter` and `shared_chapters` snapshots, and nothing new may depend on them. Read-only to
users ([#1091](https://github.com/mrviduus/textstack/issues/1091), M2.6): a re-extraction replaces a file
version's chapters whole (V2 annotations anchor by locator, not chapter id), and V2 uploads get no
chapter editing endpoints.

`book_chapters` needs `book_id` as well as `file_id`: `book_files`' referencable key is
`(user_id, book_id, id)`.

### Locator schemes

Allowed in `reading_state.current_locator` / `frontier_locator` and `annotations.locator`:

| Scheme | `value` | Written by |
|---|---|---|
| `epub-cfi` | an `epubcfi(...)` string, plus a sibling **`quote`**: the first ≤64 characters of text at the CFI — `{"version":1,"scheme":"epub-cfi","value":"epubcfi(...)","quote":"…"}`. `quote` is **required** in `reading_state.current_locator` (resume restores only if the text at the CFI still starts with it) and **optional** in `annotations.locator` (annotations carry `selected_text`) | the V2 EPUB reader (ADR-029, R0); CFIs are not sortable, so fractions sit beside them |
| `pdf-page` | position: `{"page":N}` (1-based). Annotation: legacy `PdfAnchor` `{page, rects:[{x,y,w,h}], exact}`, page-relative unscaled rects (`pdfHighlightAnchor.ts`) | the PDF viewer; ETL from legacy `page:<n>` progress and `kind:'pdf'` highlights |
| `page-name` | position only: `{"page":"<stable page key>","index":N}` — a CBZ image's archive entry name, or a pre-paginated EPUB page's spine href (#1196), its 0-based section; no `quote` (amended 2026-11-13) | the V2 reader on a CBZ ([#1188](https://github.com/mrviduus/textstack/issues/1188)) or a pre-paginated EPUB ([#1196](https://github.com/mrviduus/textstack/issues/1196)) |
| `textstack-position-v1` | legacy `TextPosition` `{chapterSlug, anchor:{prefix,exact,suffix,startOffset,endOffset}, charOffset, chapterFraction}` — a 64-char quote with 30 chars of context each side; offsets are hints (`textPosition.ts`) | ETL from `user_books.progress_position_json`, or from a scroll-only locator as `{chapterSlug, chapterFraction}` with no `anchor` (decided item 5); the transitional reader, until R8 (M2.7a); resolves only against `book_chapters` |
| `textstack-anchor-v1` | legacy `TextAnchor` `{chapterKey, prefix, exact, suffix, startOffset, endOffset}` — `chapterKey` is the chapter slug (legacy `chapterId` replaced; ids change on re-ingest) (`textAnchor.ts`) | ETL from reflow `highlights.anchor_json` on uploads; the transitional reader, until R8 (M2.7a) |

The two `textstack-*` schemes exist only for migrated rows and the transitional reader; no V2
writer produces them. They are accepted on V2 writes from the transitional reader until R8
([#1040](https://github.com/mrviduus/textstack/issues/1040)) (M2.7a, owner decision 2026-11-02,
#1112); the rules and the removal condition: [v2-sync-protocol.md](../../internal/v2-sync-protocol.md)
"Transitional locators".

`quote` on `epub-cfi` (added 2026-10-30) resolves ADR-029's contradiction 1: its position model
verifies a 64-character quote at the CFI, which the envelope as first written could not store.

`prefix`/`suffix` on `epub-cfi` (amended 2026-11-10, [#1078](https://github.com/mrviduus/textstack/issues/1078)):
an annotation's `epub-cfi` locator may carry the V2 reader's selection context as optional sibling
keys, `prefix` and `suffix` (≤32 code points each), opaque to the server (`is_locator` accepts extra
keys). The full selection is the annotation's `selected_text`, never `quote`: `quote` is the first ≤64
**code points** at the CFI, cut on a code-point boundary (a lone surrogate has no UTF-8 form). Ids the
reader mints (local books, highlights) are v4 UUIDs (rule 3). Wire rules:
[v2-sync-protocol.md](../../internal/v2-sync-protocol.md) "Annotations".

## Decision — disposition of every legacy table

Numbering and rows (2026-10-26) from [data-model.md](../data-model.md). "Archived" = in the cutover
`pg_dump` (ADR-030 §5), then dropped with the legacy database.

| # | Legacy table | Rows | V2 | Carried / note |
|---|---|---:|---|---|
| 1 | `sites` | 1 | retired (data archived only) | live fields already config (ADR-007) |
| 2 | `site_domains` | 4 | retired (data archived only) | |
| 3 | `works` | 1,433 | retired (data archived only) | |
| 4 | `editions` | 1,433 | retired (data archived only) | user-touched pairs become `books` rows (via #38); title, author, slug snapshotted into `books`/`origin` |
| 5 | `chapters` | 40,722 | retired (data archived only) | catalog text is not migrated; re-import the EPUB to read |
| 6 | `authors` | 725 | retired (data archived only) | |
| 7 | `edition_authors` | 1,437 | retired (data archived only) | author names → `books.author` for pairs |
| 8 | `genres` | 58 | retired (data archived only) | |
| 9 | `edition_genres` | 2,134 | retired (data archived only) | |
| 10 | `book_files` (catalog) | 22 | retired (data archived only) | the V2 name means an upload's file version |
| 11 | `book_assets` | 5,011 | retired (data archived only) | |
| 12 | `ingestion_jobs` (catalog) | 25 | retired (data archived only) | the V2 name is the transitional upload queue |
| 13 | ~~`lint_results`~~ | — | already dropped (`0010`) | |
| 14 | `text_stack_imports` | 1,409 | retired (data archived only) | |
| 15 | `auto_publish_jobs` | 2,993 | retired (data archived only) | |
| 16 | `book_quality_jobs` | 67 | retired (data archived only) | PDF quality cleanup is not a V2 feature |
| 17 | `seo_templates` | 24 | retired (data archived only) | |
| 18 | `seo_backfill_jobs` | 12 | retired (data archived only) | |
| 19 | `seo_backfill_settings` | 1 | retired (data archived only) | |
| 20 | `ssg_rebuild_jobs` | 11,659 | retired (data archived only) | |
| 21 | ~~`ssg_rebuild_results`~~ | — | already dropped (`0006`) | |
| 22 | `users` | 357 | → `users` | every column; `role = 'reader'`; guests stay guests |
| 23 | `user_refresh_tokens` | 170 | → `user_refresh_tokens` | sessions survive the cutover; **not carried: see Amended 2026-11-17.** |
| 24 | `admin_users` | 1 | → `users` (reshaped) | matched by email (case-insensitive) or inserted with its `password_hash`; `role = 'admin'` (legacy `Admin/Editor/Moderator` all collapse) |
| 25 | `admin_refresh_tokens` | 0 | → `user_refresh_tokens` (reshaped) | shape folded; nothing to copy |
| 26 | `password_reset_tokens` | 0 | → `password_reset_tokens` | |
| 27 | `device_authorizations` | 4 | → `device_authorizations` | |
| 28 | `oauth_clients` | 3 | → `oauth_clients` | **Not carried: see Amended 2026-11-17.** |
| 29 | `oauth_authorization_requests` | 1 | → `oauth_authorization_requests` (reshaped) | `user_id` gains its FK; **not carried: see Amended 2026-11-17.** |
| 30 | `oauth_grants` | 3 | → `oauth_grants` | MCP connections survive; **not carried: see Amended 2026-11-17.** |
| 31 | `mcp_access_keys` | 1 | → `mcp_access_keys` | minus `site_id`; **not carried: see Amended 2026-11-17.** |
| 32 | `admin_settings` | 6 | → `admin_settings` | |
| 33 | `user_books` | 96 | → `books` (reshaped) | same id; title, author, language, cover → `cover_key`, `origin {"kind":"upload"}` (clips `{"kind":"clip","sourceUrl":…}`); `tags`, `description`, `genre`, `published_year` kept; `page_count`, `toc_json` → `book_files`; `progress_*`, `is_read`/`read_at` → `reading_state` |
| 34 | `user_chapters` | 2,710 | transitional → `book_chapters` | keyed to the book's one file; `slug` → `chapter_key` (null → `'ch-' \|\| chapter_number`); generated `search_vector` not carried |
| 35 | `user_book_files` | 96 | → `book_files` (reshaped) | same id, `sha256` kept (null → hashed from disk; file missing → no row); `storage_path` → `server_storage_key`; int `format` → text (`Html` → `html`) |
| 36 | `user_ingestion_jobs` | 100 | transitional → `ingestion_jobs` | int status → text |
| 37 | `user_book_bookmarks` | 18 | retired (data archived only) | D6 |
| 38 | `user_libraries` | 246 | → `books` (reshaped) | catalog pairs (D5): `uuid_v5` id, no file, `origin {"kind":"catalog",…}` |
| 39 | `collections` | 1 | retired (data archived only) | Q3 |
| 40 | `book_collections` | 3 | retired (data archived only) | Q3 |
| 41 | `reading_progresses` | 435 | retired (data archived only) | D5: catalog positions reset; still used to select pairs |
| 42 | `bookmarks` | 9 | retired (data archived only) | D6 |
| 43 | `highlights` | 39 | → `annotations` (reshaped) | `selected_text`, `note_text`, `color`, `version` → `revision`; uploads anchored (`textstack-anchor-v1` / `pdf-page`), catalog unanchored |
| 44 | ~~`notes`~~ | — | already dropped (`0005`) | |
| 45 | `reading_sessions` | 587 | → `reading_sessions` (reshaped) | one nullable `book_id`; `client_session_id` = legacy `id` |
| 46 | `reading_goals` | 1 | retired (data archived only) | D6 |
| 47 | `user_achievements` | 154 | retired (data archived only) | D6 |
| 48 | `book_insight` | 7 | → `book_insight` (reshaped) | `edition_id`/`user_book_id` → `book_id`; text, question, source, `review_json` kept |
| 49 | `review_question` | 11 | → `review_question` | SRS state kept |
| 50 | `vocabulary_words` | 1,824 | → `vocabulary_words` (reshaped) | word, translation, definition, stage, interval, `consecutive_correct`, next/last review; legacy `sentence` + `book_title` + book → one `vocabulary_examples` row; case variants merged (decided item 4) |
| 51 | `vocabulary_reviews` | 461 | → `vocabulary_reviews` | `operation_id = uuid_v5(legacy id)`; `client_recorded_at = created_at` |
| 52 | `user_vocabulary_settings` | 0 | retired (never had durable data) | D6 |
| 53 | `pending_vocabulary_words` | 0 | retired (never had durable data) | D6 |
| 54 | `word_lookups` | 65 | retired (data archived only) | D6 |
| 55 | ~~`word_frequencies`~~ | — | already dropped (`0009`) | |
| 56 | `word_clusters` | 100 | retired (data archived only) | D6 |
| 57 | `tutor_session` | 6 | retired (data archived only) | D6 |
| 58 | `llm_traces` | 3,852 | → `llm_traces` | |
| 59 | `agent_run` | 104 | → `agent_run` (reshaped) | minus `edition_id` |
| 60 | ~~`shadow_runs`~~ | — | already dropped (`0007`) | |
| 61 | `models` | 8 | retired (data archived only) | D7: routing lives in `Ai:Routes` |
| 62 | `model_promotions` | 0 | retired (never had durable data) | D7 |
| 63 | `eval_runs` | 34 | → `eval_runs` | |

**Tally (58 live):** 23 carried into a V2 table (11 of them reshaped), 2 transitional, 33 retired
(30 archived only, 3 never held durable data); 5 rows already dropped.

## Decision — data deliberately NOT carried

Owner exceptions, written here so the ETL's validation can treat them as expected, not as loss.
Every row below is in the cutover `pg_dump` archive (outside restic retention, tag `pre-v2-cutover`)
and can be read back from it; none is silently lost.

| Data | Why |
|---|---|
| Catalog positions (`reading_progresses`) | D5: positions reset; the book row survives without a file |
| `bookmarks`, `user_book_bookmarks` | D6. Annotations require `selected_text`; a location-only bookmark does not fit them (see Alternatives) |
| `reading_goals`, `user_achievements` | D6 |
| `pending_vocabulary_words`, `word_lookups`, `user_vocabulary_settings`, `word_clusters`, `tutor_session`, and the cluster/tutor/embedding columns of `vocabulary_words` | D6: only words, examples and reviews survive |
| `collections`, `book_collections` | Q3: 3 rows, polymorphic `book_id` with no FK |
| `models`, `model_promotions` | D7: configuration (`Ai:Routes`) |
| `book_quality_jobs` | catalog/PDF quality pipeline, not part of V2 |
| `user_books.takedown_at`/`takedown_reason`, metadata-enrichment status fields, `total_word_count`, `seo_source`, `suggested_tags*` | decided item 3: catalog/SEO/enrichment machinery, not library data |
| `user_chapters.content_quality_score` | not in `book_chapters`' column list; PDF quality cleanup is not a V2 feature |
| `vocabulary_words.total_reviews`/`correct_reviews` | decided item 4: derived from `vocabulary_reviews` |
| The losing card of a case-variant vocabulary merge (its SRS state) | decided item 4: its examples and reviews move to the survivor |
| All catalog, SEO and SSG content (#1–#20) | D3: the public catalog is retired within V2 |

## Consequences

**Positive**
- The baseline is the final schema: 26 tables grouped by module, no `site_id`, no polymorphic keys,
  no second user table, no second reading model.
- Every legacy table has exactly one recorded fate (above); the ETL validation checks the carried
  ones and expects the rest.
- Ownership is enforced by the schema (composite FKs), not only by query filters.

**Costs**
- **Transitional tables.** `book_chapters` + `ingestion_jobs` and their repository/worker live until
  R8; the sunset is in the table comment and gates M6.4.
- **Catalog highlights become unanchored quotations** (text and note kept, no locator, no `file_id`).
  No legacy-to-CFI conversion is attempted.
- **Catalog books are readable only after re-import**: a `books` row with no `book_files` row.
- **Guests are unchanged**: ADR-014 sessions are `users` rows; local-first reading still needs no
  session. The merge is rewritten per aggregate (plan §6.1).
- **`mcp_access_keys` stays** beside `oauth_grants` until an explicit retirement decision.
- Legacy positions on uploads survive only as `textstack-position-v1`/`pdf-page` and resolve only
  while `book_chapters`/the PDF viewer exist; the V2 EPUB reader starts those books from the fraction.

## Alternatives considered

- **≤20 tables by merging token tables** (refresh, reset, OAuth, device, MCP keys into one). They
  have different lifecycles and security rules (reuse detection, PKCE, device polling); one bucket
  table needs a `kind` column and nullable fields per kind. Rejected; ~20 is a guide, not a cap.
- **Vocabulary as one JSON table.** Breaks rule 8: reviews and due dates are queried. Rejected.
- **Keeping both reading models** (catalog `reading_progresses` beside upload state). The point of
  V2 is one book model; D5 resets catalog positions. Rejected.
- **Bookmarks as location-only annotations.** `annotations.selected_text` is `NOT NULL` with a
  non-blank CHECK — the property that makes a legacy quotation survive without a locator. Making it
  nullable for bookmarks weakens every annotation. Rejected; D6 retires bookmarks.
  (Still rejected. The V2 reader's bookmarks, "Amended 2026-11-15", keep `selected_text`: they are not
  location-only.)
- **EF Core for V2 tables.** ADR-030 §2: V2 is Dapper-only; EF leaves with the legacy database.

## Open items handed to M1.1 (and M3)

Mechanical (M1.1):
- Exact DDL review of the 17 non-draft tables against the legacy columns; the index set (draft
  indexes + legacy indexes still queried); `COMMENT ON` every table (rule 1).
- Seed for `oauth_clients` (pre-registered clients, if any) vs ETL copy — one, not both.
- `migrate.sh` cannot `CREATE DATABASE`; `migrator-v2` needs an idempotent step against the
  maintenance database (ADR-030 costs).
- `/health/ready`, `health-check.yml`, `backup.yml`, the pre-deploy dump, `make backup` and
  `restore-drill.yml` must cover both databases before V2 holds anything worth keeping (ADR-030).

## Decided 2026-10-30 (were open items 1–7)

Owner decisions on the substantive items found reading the legacy DDL. The table rows above carry
the schema deltas; these are the ETL rules M3 implements and validates.

1. **Clips stay, as HTML.** `book_files.format CHECK (format IN ('epub','pdf','html'))`. Clips
   (`user_books.is_clip`, `user_book_files` format `Html`, `UserBookService.ClipAsync`) migrate as
   they are; `source_url` moves to `books.origin` as `{"kind":"clip","sourceUrl":…}`.
2. **Null `sha256` → hash the bytes on disk.** If the file is missing, the book migrates **without a
   `book_files` row** — the same state as a catalog book ("file not imported") — and is listed in
   the ETL report. Never a hard failure.
3. **Orphan `user_books` columns.** Carried: `tags` → `books.tags text[] NOT NULL DEFAULT '{}'`;
   `description`, `genre`, `published_year` → nullable `books` columns (text, text, int);
   `page_count` → `book_files.page_count int`; `toc_json` → `book_files.toc jsonb` (both nullable);
   `is_read`/`read_at` fold into `reading_state.completed_at`. Retired (archive only):
   `takedown_at`, `takedown_reason`, the metadata-enrichment status fields, `total_word_count`,
   `seo_source`, `suggested_tags*`.
4. **Vocabulary case merge.** Legacy cards that collapse onto one `(user_id, language, word_key)`
   merge: the survivor is the card with the higher `total_reviews`, tie → newer `updated_at`; the
   examples and reviews of both attach to it; `word` keeps the survivor's spelling.
   `is_retired`/`retired_at` → `retired_at` (was `deleted_at`; reversed by owner decision 1 of the sync
   PDD, 2026-10-30, carried by migration `0001` — see Amended). `total_reviews`/`correct_reviews` are not stored —
   derived from `vocabulary_reviews`. For migrated rows, `vocabulary_reviews.payload_sha256` and
   `vocabulary_examples.payload_sha256` = lowercase-hex sha256 of the **canonical JSON** of the
   migrated payload: keys sorted, UTF-8, no insignificant whitespace.
5. **Scroll-only upload progress is kept.** A `scroll:<slug>:<px>` locator with no
   `progress_position_json` becomes a `reading_state` row with `textstack-position-v1` carrying
   `chapterSlug` and `chapterFraction` only, no `anchor`; the row's `book_fraction` column comes
   from the legacy progress. The chapter is never dropped.
6. **Chapter-key fallback.** `book_chapters.chapter_key = COALESCE(slug, 'ch-' || chapter_number)`;
   the same fallback applies wherever a legacy chapter is referenced from annotations or examples.
7. **`admin_users` → `users` by email.** Match case-insensitively on email to an existing user and
   set `role = 'admin'`; no match → insert a `users` row with the admin's `password_hash`. Legacy
   Editor/Moderator map to `admin` (production has one admin).

## Amended 2026-11-01 — migration `0001` ([#1086](https://github.com/mrviduus/textstack/issues/1086))

The first change after the baseline, `database/v2/migrations/0001_sync_protocol_deltas`: what the
[sync PDD](../../internal/v2-sync-protocol.md) ("Changes required" item 1, "Owner decisions" 1, 5, 6, 12) and
M1.4's findings ([#1047](https://github.com/mrviduus/textstack/issues/1047)) need. The baseline file
is never edited (ADR-026); the rows and rules above read with these deltas:

- **Rule 2 gains:** every composite `(user_id, …)` FK is `ON UPDATE CASCADE`. The guest→account
  merge (M2.5, [#1023](https://github.com/mrviduus/textstack/issues/1023)) reparents by
  `UPDATE … SET user_id` on the aggregate roots, and the key does the rest — with three edges the
  merge itself owns (`tests/TextStack.Persistence.Tests/Schema/MergeReparentTests.cs` pins each):
  the order is **words, then books, then book-less `reading_sessions`** (an example's word FK is
  immediate, its book FKs deferred; a session whose `book_id` is null matches no cascade and stays
  behind unless moved by hand); a unique key the target already holds aborts the whole statement
  (23505 on `(user_id, operation_id)` of checkpoints, shares, examples, reviews, on
  `(user_id, client_session_id)` of sessions, on `(user_id, language, word_key)` of words — a device
  replaying its outbox after sign-in reuses its `operation_id`s, decision 13), so the merge checks
  collisions and ownership before it moves anything (owner decision 12); and the tables that point
  only at `users` (refresh tokens, reset tokens, OAuth requests and grants, device authorizations,
  MCP keys, `agent_run`) are reached by no cascade — the merge decides each: refresh and reset
  tokens, OAuth requests, device authorizations, OAuth grants and MCP keys die with the guest (a
  credential minted under a guest session on a shared device must not become the account's), agent
  runs move. `tests/invariants.sql` pins the cascade
  on every `(user_id, …)` FK.
- **`discussion_checkpoints`:** the share FK is `ON DELETE SET NULL (shared_chapter_id)`; a share
  delete is one statement (M1.4's unlink and its two locks are gone). The baseline's comment above
  that FK ("Deleting a share first clears shared_chapter_id here") now describes the FK's own action.
- **`reading_state`:** `reset_revision bigint NULL`, `CHECK (reset_revision BETWEEN 1 AND revision)` —
  the revision a reset produced, so a stale writer learns it lost to a reset, not a move.
- **`review_question`:** the prompt index is `(user_id, book_insight_id, prompt_hash)` (rule 2).
- **`book_insight`:** `CHECK (review_json IS NULL OR chapter_slug IS NOT NULL)` (ADR-016).
- **`annotations`:** index `(user_id, book_id, created_at, id) WHERE deleted_at IS NULL`.
- **`vocabulary_words`:** `retired_at timestamptz NULL` — a mastered word is retired, not deleted;
  the due index excludes it. Reverses decided item 4's `→ deleted_at`: `deleted_at` is only an
  explicit delete (owner decision 1).
- **`books`:** `revision bigint NOT NULL DEFAULT 1`, `ck_books_revision` — metadata edits are
  revision-guarded (owner decision 5).
- **`book_files`:** `content_removed_at timestamptz NULL` — "stop syncing this file": the server's
  bytes are deleted and no client re-uploads on its own (owner decision 6).

## Amended 2026-11-02 — migration `0002` ([#1092](https://github.com/mrviduus/textstack/issues/1092), [#1047](https://github.com/mrviduus/textstack/issues/1047))

`database/v2/migrations/0002_identity_and_indexes`: M2.5's identity bundle (owner decision
2026-11-02 on #1092) and the indexes M1.5–M2.4 collected on #1047.

- **`users`:** `credentials_reset_at timestamptz NULL`, stamped by the password reset in the statement
  that spends its code, with `clock_timestamp()` once the user row is locked (a rotation the reset
  waited for mints its token after the reset's transaction began). A credential minted from an access
  token issued before it (`iat < credentials_reset_at`) is refused — a session re-issue, a device
  approval (`DeviceApprovalResult.Unauthorized`, the login stays pending), an MCP key, an OAuth consent —
  under the user row's `FOR SHARE`, so a reset committing meanwhile is seen. A grant is connected only
  for a consent requested after the stamp, and the reset expires approved, unexchanged OAuth requests
  as it expires approved device logins. Every sign-in takes that lock, so none
  commits beside a reset unseen. Standard `iat` has whole seconds. M5.1 adds the signed
  `ts_iat_ticks` issue-time claim (UTC ticks) so a fresh sign-in in the reset's own second is not
  rejected. It is read only after signature/audience validation; older tokens use the conservative
  whole-second `iat` fallback and a token minted before the reset is refused. The stamp is the
  database's clock and the issue time the api's: one host (compose) keeps them one
  clock; split across hosts, their skew is a window in which a pre-reset token passes.
- **`user_refresh_tokens`:** `kind text NOT NULL`, `ck_user_refresh_tokens_kind` (`reader`, `admin`)
  replaces the `adm.` hash prefix; `token_hash` stays unique across kinds. `family_id uuid NOT NULL`
  (the sign-in's first session's id), copied by every rotation, with
  `ix_user_refresh_tokens_family_id_expires_at`. The family revoke is one `DELETE`; the 90-day absolute
  lifetime reads the family's first row (its `created_at`); the sweep deletes a family whole once none
  of it lives (any cutoff), so a replayed token of a live family always finds its successor and its
  family, and the first row is there while any member is. `0002` signs every V2 session out; M5's
  session port starts families fresh.
- **Change feeds:** `(user_id, updated_at, id)` on `books`, `annotations`, `vocabulary_words`;
  `(user_id, updated_at, book_id)` on `reading_state` (its key).
- **`vocabulary_words`:** the due index is `(user_id, next_review_at, id)`, `0001`'s predicate kept.
- **Sweeps:** `ix_password_reset_tokens_expires_at`; `ix_oauth_grants_refresh_token_expires_at` and
  `ix_oauth_grants_revoked_at` (partial) — the grant sweep's `OR` uses indexes only with both arms.
- **`device_authorizations`:** `ix_device_authorizations_user_code` is unique among pending logins; a
  pending login past its deadline holds its code until decided or swept. `0002` expires every pending
  login first (expired ones could share a code).
- **`discussion_checkpoints`:** `ix_discussion_checkpoints_user_id_book_id_chapter_key` on
  `(user_id, book_id, chapter_key, created_at, id)` for the `?chapterKey=` page.

Not changed, decided on #1047: `reading_state` already has `ck_reading_state_frontier_ahead`
(`frontier_fraction >= book_fraction`) since the baseline; `books.origin` gets no `? 'kind'` CHECK
yet — every writer sets a kind (`Book.Origin` defaults to `{"kind":"upload"}`), but the column's own
default is `'{}'`, and the CHECK worth having names the kinds the ETL (M3.2) settles, so it comes with
M3.1.

Related: [v2-plan.md](../../internal/v2/v2-plan.md) · [ADR-030](ADR-030-two-databases-one-cutover.md) ·
[ADR-028](ADR-028-dapper-and-repositories.md) · [ADR-026](ADR-026-sql-first-migrations.md) ·
[ADR-014](ADR-014-guest-sessions.md) · [ADR-016](ADR-016-chapter-review-lives-in-book-insight.md) ·
[v2-library-draft.sql](../../internal/v2/v2-library-draft.sql) · [data-model.md](../data-model.md).

## Amended 2026-11-07 — `book_files.format` gains four formats ([ADR-032](ADR-032-one-engine-foliate-fork.md), [#1128](https://github.com/mrviduus/textstack/issues/1128))

V2 reads MOBI, AZW3 (KF8), FB2 and CBZ on the device through the foliate-js fork, with no server
extraction. `ck_book_files_format` becomes `format IN ('epub','pdf','html','mobi','azw3','fb2','cbz')`.
Carried by migration `0005_book_formats`, which also widens `ck_ingestion_jobs_source_format` with
`mobi`, `azw3`, `cbz` (the list stays `book_files.format` plus `unknown`). The locator rule moves with it: `epub-cfi` fits the new formats,
`pdf-page` stays PDF-only (#1122's scheme-fits-file check, in `SyncValidation` and the reading-state
write SQL). No `ingestion_jobs` row is enqueued for the new formats.

## Amended 2026-11-13 — the `page-name` locator scheme ([#1188](https://github.com/mrviduus/textstack/issues/1188))

Owner decision 2026-11-13: a page-based position is its own scheme, not a quote-less exception on
`epub-cfi` (which keeps requiring `quote` on every reading position). `page-name` names a page by a
stable key: `{"version":1,"scheme":"page-name","value":{"page":"<key>","index":N}}`.

- `page`: the page's key, as the file names it — a CBZ image's entry name in the archive (the page
  restores only if the book still has an entry of that name); for a pre-paginated EPUB ([#1196](https://github.com/mrviduus/textstack/issues/1196))
  the spine item's href, which foliate uses as the section id. 1–512 UTF-16 units, not blank, no
  control character (Unicode Cc), storable (no NUL, no lone surrogate).
- `index`: the page's 0-based section (Int32 ≥ 0): a hint for "same page" (ADR-019 by section) and the
  CFI the page's store keeps beside the name. Restore never trusts it over `page`.
- No other member, no `quote`: the position's fraction is the reading state's `book_fraction`.
- Reading-state `current_locator` / `frontier_locator` only. Never an annotation locator: a CBZ has no
  text to highlight, and a fixed-layout EPUB's highlights would be `epub-cfi`.
- Fits a `cbz` file (the scheme-fits-file check, `SyncValidation.FitsFile` and the reading-state
  write SQL), and since #1196 (2026-11-13) an `epub`: the server cannot tell a pre-paginated EPUB from a
  reflowable one, so it takes `page-name` on any `epub`; a reflowable EPUB's clients always write
  `epub-cfi` (its positions have a quote). No migration: `is_locator()` never checked the format.
- SQL: migration `0006_page_name_scheme` adds `page-name` to `is_locator()`'s list (the envelope only;
  the quote rule already refuses a `quote` on it). Its down refuses while any row holds one.

Wire rules: [v2-sync-protocol.md](../../internal/v2-sync-protocol.md) "Page positions".

## Amended 2026-11-15 — the V2 reader's bookmarks are annotations ([#1314](https://github.com/mrviduus/textstack/issues/1314))

Owner decisions: 2026-11-11 (r8-parity-audit §6, item 1), the V2 reader has bookmarks; 2026-11-15, a bookmark
is an annotation of colour `bookmark`, with no `kind` column. D6 stands for the legacy data: `bookmarks` and `user_book_bookmarks` are still not carried (chapter- and page-level rows
with no text; archived only).

A V2 bookmark is an `annotations` row whose `color` is `bookmark`. **No table, no column, no migration.**

- `selected_text`: the first words at the place (≤ 120 UTF-16 units). The `NOT NULL` non-blank CHECK
  holds for it as for every annotation: a bookmark survives without its locator as a quotation of where
  it was, the rule that made the location-only form rejected (Alternatives).
- `locator`: `epub-cfi` over those words, with its `quote`. `note_text` null. `file_id` its file version.
- Revision, tombstone (`deleted_at`), change feed, own-write check, merge and account deletion: the
  annotation's, unchanged.
- `color` was never enumerated (PDD "Annotations"), so the server needs no change. The kind lives in
  `color` because every client and both local stores already carry that field. A `kind` column was the
  alternative; the owner chose `color` (2026-11-15).
- Every reader of annotations as highlights leaves a `bookmark` row out (the V2 reader's lists, the
  transitional mobile reader's list). A consumer added later (MCP highlights on V2, chapter-review
  notes) must do the same.
- Not where an annotation does not fit: a `page-name` place (CBZ, pre-paginated EPUB) and a PDF page
  take no bookmark yet ([#1350](https://github.com/mrviduus/textstack/issues/1350)).

Wire rules: [v2-sync-protocol.md](../../internal/v2-sync-protocol.md) "Annotations".

## Amended 2026-11-08 — `takedown_at` ([#1027](https://github.com/mrviduus/textstack/issues/1027))

- `user_books.takedown_at`: its meaning is carried into V2 as content-removed (`books.removed_at` and
  `book_files.content_removed_at` = `takedown_at`, no bytes, no chapters; the ETL runbook §4, in git history);
  the column itself stays retired (decided item 3).

## Amended 2026-11-17 — sessions and assistant connections were not carried (M5, [#1031](https://github.com/mrviduus/textstack/issues/1031))

- Rows 23 and 28–31 of the inventory (`user_refresh_tokens`, `oauth_clients`, `oauth_authorization_requests`,
  `oauth_grants`, `mcp_access_keys`) were planned as copies; the ETL did not carry them. The tables exist on
  V2 and started empty.
- Effect at the production switch (2026-11-17): every user signed in again, and MCP connectors were
  connected again. Log: the cutover log (in git history); the archive: [backup.md](../../internal/ops/backup.md#the-legacy-archive-pre-v2).

## Amended 2026-11-17 — the transitional tables stay (M6, owner decision D8)

- `book_chapters` and `ingestion_jobs` are **not** dropped at M6.4. The MCP chapter tools (`get_my_chapter`,
  `share_chapter`) and clip extraction read them; dropping them would take chapter text away from the assistant.
  They stay, with `V2IngestionWorker` and `Extraction`, until a replacement for those readers exists. Decision:
  [`m6-deletion-plan.md`](../../internal/v2/m6-deletion-plan.md) §3 D8.
- **Done (ADR-033 P5, #1525):** the replacement exists (the reader's TOC in `book_files.toc`); the worker,
  `Extraction` and both tables are gone, dropped by `0010_drop_book_chapters_and_ingestion_jobs`.
- The legacy reader they fed is gone (R8), so the "Transitional" table comment ("Dropped at M6.4") is now stale;
  changing it is a migration and is not done here.
- `migration_runs` (the ETL ledger) was dropped at M6 by `0007_drop_migration_runs`, as planned.

## Amended 2026-12-03 — the answers are not kept (Database phase 2, [#1783](https://github.com/mrviduus/textstack/issues/1783))

Owner decisions 2026-12-03. Migration `0025` adds `vocabulary_words.last_review_operation_ids` (the last 20, the
newest first), `last_review_sha256` and `last_review_stage_before` (of the newest): a card keeps only these, for a
replay. Decided item 4 changes: the totals
of answers are not derived from `vocabulary_reviews` any more, and nothing shows them. The metrics show only the
words reviewed in the last 30 days (`last_reviewed_at`). A retry of any of the last 20 answers is a replay
(v2-sync-protocol.md, "Replay of an answer"). The review hash has no `wordId` now: a guest → account merge moves a
card's last answers to the account's card. `vocabulary_reviews` dropped with migration `0027` (amended below).

## Amended 2026-12-03 — examples live in the card (Database phase 2, [#1783](https://github.com/mrviduus/textstack/issues/1783))

Owner decision 2026-12-03. Migration `0026` adds `vocabulary_words.examples`
(a jsonb array, oldest first): a card's examples are a small list that is always read whole. The changes to this ADR:
- An example's operation id is unique per card, not per user. The card's lock checks it.
- Rule 9's deferred provenance FKs do not apply to examples: no FK checks an example's book and file. The API checks
  them before the write, a merge rewrites them, and `database/tests/invariants.sql` checks them.
- Migration `0027` drops `vocabulary_examples` and `vocabulary_reviews`, after a final sync of the deploy windows of `0025` and `0026`.

**Note (2026-12-03):** [ADR-038](ADR-038-one-sessions-table.md) (Accepted) replaces the identity tables of this ADR with `users` and one `sessions` table.
