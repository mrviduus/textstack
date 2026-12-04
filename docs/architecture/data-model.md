# Data Model

The one map of the PostgreSQL schema (`textstack_v2`, [ADR-031](adr/ADR-031-v2-schema.md)): every table
and what it is for. Column-level truth: [`database/migrations/`](../../database/README.md), the baseline
[`0000_baseline.up.sql`](../../database/migrations/0000_baseline.up.sql) plus every numbered migration
after it, read in order ([ADR-026](adr/ADR-026-sql-first-migrations.md)).

**Update this page in the same PR as any schema change.** A PR that adds, drops or reshapes a table
changes its row here.

## Tables

16 app tables (`schema_migrations`, the migrator's ledger, is not counted), created and migrated by `migrator` ([database/](../../database/README.md)).
| Module | Table | A row is |
|---|---|---|
| Identity | `users` | an account: reader, guest or staff (`role`); `discoverable`: shown on book cards; `telegram_*`: the Telegram chat of the account, and its one-time link code; `wishlist`: the books the reader wants to read (an Open Library work, not in the library yet), a jsonb array |
| | `sessions` | a credential of an account (ADR-038), by `kind`: `reader` or `admin` (a session: a refresh token in a family), `mcp_key` (a `tsk_…` connect key, no expiry) or `mcp_oauth` (an MCP OAuth grant: the refresh token, plus `access_hash` and the client). `revoked_at` revokes a key or a grant. A device-flow login is a `reader` row with a `status`: `pending`, then `approved` or `denied`. It is `active` when the device redeems it: it is then the device's session. It has a `device_code_hash` and a `user_code`, and no token until it is active. An active row keeps its codes, so a second poll gets `expired_token` |
| | `oauth_clients` | not used since S7a: a registered client id is signed and carries the client (ADR-038). Dropped in S8 |
| | `oauth_authorization_requests` | not used since S7a: the OAuth request and code are signed; a grant's `origin_code_hash` spends the code. Dropped in S8 |
| | `device_authorizations` | not used since S7b: a device-flow login is a `sessions` row. Dropped in S8 |
| Library | `books` | a library entry |
| | `book_files` | an exact file version |
| Friends | `friend_requests` | a request from one account to another to read a book together. Two accounts are friends while the pair has an accepted request (one per pair, a unique index) |
| Reading | `reading_state` | the accepted position + frontier for one book |
| | `reading_sessions` | a reading interval |
| Annotations | `annotations` | a highlight + note, or an unanchored quotation |
| Vocabulary | `vocabulary_words` | one card per owner/language/word_key; `examples`: its source sentences, a jsonb array; `last_review_*`: the ids of its last 20 answers, for a replay |
| Discussion | `shared_chapters` | an explicit chapter snapshot for MCP |
| | `discussion_checkpoints` | one saved stage of a discussion |
| | `book_insight` | an assistant conclusion |
| Ops | `llm_traces` | one LLM call |

**Book grants** ([ADR-036](adr/ADR-036-friends-and-book-grants.md)) have no table of their own. A grant is the friend's
`books` row with `origin = {"kind":"grant","ownerUserId":…,"ownerBookId":…}` and a `book_files` row that names the
owner's stored file (no copy). The grant is live while that row has no `removed_at`; a revoke removes it. At most 5
live grants per book, one per friend (the unique index `ix_books_grant_owner_book_id_user_id`).

## Core relationships

Every owned row carries `user_id`; children key on `(user_id, book_id)` composite FKs, so a row can
never point at another user's book.

```mermaid
erDiagram
    users ||--o{ books : owns
    books ||--o{ book_files : "file versions"
    book_files ||--o| reading_state : "position in"
    books |o--o{ reading_sessions : "read in"
    books ||--o{ annotations : has
    users ||--o{ vocabulary_words : saves
    books ||--o{ shared_chapters : shares
    books ||--o{ discussion_checkpoints : discusses
    books ||--o{ book_insight : concludes
    users ||--o{ friend_requests : "sends, gets"
```

## PII / GDPR map

| Table | Fields | Notes |
|-------|--------|-------|
| `users` | email, name?, picture?, google_subject?, apple_subject?, last_active_at, telegram_chat_id?, wishlist (titles) | Primary PII; admins are `role = 'admin'`; the Telegram chat is where friend requests go |
| `sessions` | user id + token hash; a grant's client name and redirect URI | Sessions, connect keys, OAuth grants, device logins |
| `reading_state`, `reading_sessions` | user_id | Behavioural |
| `vocabulary_words` | user_id, examples (sentences from books) | Learning patterns |
| `annotations`, `shared_chapters`, `discussion_checkpoints`, `book_insight` | user_id | Annotations, assistant output |
| `device_authorizations`, `oauth_authorization_requests` (until S8) | user id | Credentials |
| `llm_traces` | user_id?, prompt/response text (scrubbed before write) | `user_id` has no FK: account deletion does not delete the traces, and a merge keeps the guest's id. Their text goes after 30 d |
| `books`, `book_files` | user_id | Uploaded content + library |
| `friend_requests` | two user ids, a book title | Social graph; a discoverable reader's name and picture show on the cards of books in the library |
| `books.origin` of a grant | the owner's user id and book id | Who lets whom read a book; the readers of a shared book see each other's name, picture and percent |

**Guest users**: `users.is_guest = true` ([ADR-014](adr/ADR-014-guest-sessions.md)). Nothing sweeps
abandoned guests today (see [STATUS.md](../STATUS.md)). **Account deletion**: `DELETE /me/account`
(`AccountEndpoints.cs`) deletes the `users` row; every owned table cascades from it. Retention:
`RetentionCleanupWorker` (daily).

## Migrations

Plain SQL `up`/`down` files in `database/migrations/`, applied only by the `migrator` container
([ADR-021](adr/ADR-021-migrations-owned-by-the-migrator.md), [ADR-026](adr/ADR-026-sql-first-migrations.md));
a schema behind the Api's build shows as `/health/ready` 503. How to add one: [database/README.md](../../database/README.md).

## See also

- [../internal/ops/backup.md](../internal/ops/backup.md) — backup + restore drill
