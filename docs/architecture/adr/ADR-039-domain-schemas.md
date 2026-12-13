# ADR-039 — Domain schemas in textstack_v2

**Status:** Accepted (owner, 2026-12-04) · **Date:** 2026-12-04 · **Builds on:** [ADR-031](ADR-031-v2-schema.md) (the V2 schema), [ADR-034](ADR-034-architecture-tests.md) (architecture tests), [ADR-038](ADR-038-one-sessions-table.md) (one sessions table) · **Issue:** [#1783](https://github.com/mrviduus/textstack/issues/1783) (Database phase 2, slices S8–S9)

## Context

After S8 the database has 13 app tables, all in the `public` schema. The backend has feature folders
(ADR-034), and each feature owns its tables. The database does not show that ownership:
`\dt` lists 13 names with no groups.

ADR-034 rule 4 keeps a feature to its own repository ports, but it reads IL. A repository can still
name another feature's table in its SQL text, and no test sees the SQL.

## Decision

### Schemas (slice S9)

The tables move into 6 schemas, one for each domain:

| Schema | Tables |
|---|---|
| `identity` | `users`, `sessions` |
| `reading` | `books`, `book_files`, `reading_state`, `reading_sessions`, `annotations` |
| `words` | `vocabulary_words` |
| `social` | `friend_requests` |
| `assistant` | `shared_chapters`, `discussion_checkpoints`, `book_insight` |
| `ops` | `llm_traces` |

- The migrator's ledger `schema_migrations` stays in `public`.
- The function `is_locator()` moves to `reading`. Only `reading` tables use it.
- An FK can go from one schema to another. For example, every `user_id` FK refers to `identity.users`.
  `ops.llm_traces.user_id` stays without an FK: a trace outlives its user (ADR-031).
- The SQL in the code names every table with its schema: `identity.users`, not `users`.
- The database `search_path` lists the 6 schemas only as a safety net. The code does not rely on it.
- `ALTER TABLE … SET SCHEMA` moves a table with its data, indexes, constraints and FKs. No row is copied.
  The migration also leaves a view in `public` for each table, for one deploy, so the old Api works in the
  deploy window (the S5 lesson). The views drop one deploy later (0034, S9b).
- The `search_path` puts `public` last, so a name with no schema finds the table, not its view.
- A dump keeps no database `search_path`. The backup check and the restore drill set one themselves.

### ADR-034 rule 6 (slice S9)

**A repository file names only the tables of its own schema.** The test reads the source text of the
files in `Infrastructure/Persistence/Repositories/`, not IL. It finds each `schema.table` name in the SQL
and fails when a file names tables of two schemas, naming `file -> schema.table`. It also fails on a
known table name with no schema (`JOIN users`), because the `search_path` would hide a cross-schema use.

Some files join domains on purpose. They are on an allow-list, and each entry has its reason:

- `AccountMergeRepository*`: a guest merge moves the rows of every domain in one transaction.
- `FriendRepository`: a friend's card shows the friend's name, book and reading progress.
- `BookGrantRepository`: a shared book shows its owner and its readers.
- `LibraryRepository`: a shared book shows the name of its owner.
- `UserRepository`: an account delete revokes the book grants of the account (`BookGrantRepository.Revoke`).
  The text check cannot see this use (the SQL comes from another file's constant), so the entry is there to
  say it.
- `ReaderBookIndex` (added 2026-12-10, #1876): the search suggestions show the books of friends and of
  discoverable readers, so the SQL reads `reading.books`, `identity.users` and `social.friend_requests`, as the
  readers on a book card do (`FriendRepository`).
- `AdminStatsRepository` (added 2026-12-13): the owner's numbers for marketing (`GET /admin/stats`) count the
  rows of every domain. It only reads, and it gives totals, never one reader's rows.

A new entry on the allow-list is a code change with a reason, reviewed like any other.

## Rejected

- **One database per domain**: an account delete and a guest merge must change every domain in one
  transaction. Two-phase commit is too much for one server.
- **Keep `public` and only prefix the names** (`identity_users`): the names change, but nothing groups
  the tables, and `\dn` shows nothing.
- **An IL check for rule 6**: SQL is text in a string constant. IL shows the string, but not which
  tables it names.

## Consequences

- `\dn` shows the domains, and `\dt identity.*` shows one domain.
- A text check can miss SQL that is built at run time, or a constant of another file. The repositories build
  no table names at run time.
- Rollback of S9 is code first, then the schema: the S8 code works on the new schema through the
  `search_path`, but the S9 code does not work on the old one.
- Every SQL string changes once in S9: a large diff with no change in behavior.
- With the `search_path`, a table name with no schema still works in psql and in old scripts. In a
  repository, the rule 6 test refuses it.
- Some tools name `public` today, and S9 changes them too: `database/tests/invariants.sql` (the table set,
  the view check, `public.is_locator`), `restore-drill.yml`, `backup-verify.sh` and the Persistence
  fixture's table list.
