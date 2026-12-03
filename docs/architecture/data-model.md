# Data Model

The one map of the PostgreSQL schema (`textstack_v2`, [ADR-031](adr/ADR-031-v2-schema.md)): every table
and what it is for. Column-level truth: [`database/migrations/`](../../database/README.md), the baseline
[`0000_baseline.up.sql`](../../database/migrations/0000_baseline.up.sql) plus every numbered migration
after it, read in order ([ADR-026](adr/ADR-026-sql-first-migrations.md)).

**Update this page in the same PR as any schema change.** A PR that adds, drops or reshapes a table
changes its row here.

## Tables

26 app tables (`schema_migrations`, the migrator's ledger, is not counted), created and migrated by `migrator` ([database/](../../database/README.md)).
| Module | Table | A row is |
|---|---|---|
| Identity | `users` | an account: reader, guest or staff (`role`); `discoverable`: shown on book cards; `telegram_*`: the Telegram chat of the account, and its one-time link code |
| | `user_refresh_tokens` | a session |
| | `password_reset_tokens` | a reset code |
| | `oauth_clients` | a registered MCP client |
| | `oauth_authorization_requests` | a pending OAuth authorization |
| | `oauth_grants` | an MCP OAuth token pair |
| | `device_authorizations` | a device-flow login attempt |
| | `mcp_access_keys` | a `tsk_…` connect key |
| | `telegram_links` | no code uses it since `0019` (the chat is on `users`); it drops in S3b ([#1777](https://github.com/mrviduus/textstack/issues/1777)) |
| Library | `books` | a library entry |
| | `book_files` | an exact file version |
| | `wishlist_items` | a book the reader wants to read (an Open Library work, not in the library yet) |
| Friends | `friend_requests` | a request from one account to another to read a book together. Two accounts are friends while the pair has an accepted request (one per pair, a unique index) |
| | `friendships` | no code uses it since `0020` (friends are the accepted requests); it drops in S4b ([#1777](https://github.com/mrviduus/textstack/issues/1777)) |
| | `book_grants` | no code uses it since `0020` (a grant is the friend's `books` row); it drops in S4b ([#1777](https://github.com/mrviduus/textstack/issues/1777)) |

| Reading | `reading_state` | the accepted position + frontier for one book |
| | `reading_sessions` | a reading interval |
| Annotations | `annotations` | a highlight + note, or an unanchored quotation |
| Vocabulary | `vocabulary_words` | one card per owner/language/word_key |
| | `vocabulary_examples` | a source sentence for a card |
| | `vocabulary_reviews` | one answer |
| Discussion | `shared_chapters` | an explicit chapter snapshot for MCP |
| | `discussion_checkpoints` | one saved stage of a discussion |
| | `book_insight` | an assistant conclusion |
| Ops | `llm_traces` | one LLM call |
| | `admin_settings` | no code uses it (the admin session lifetimes are configuration, #1777); it drops in S2b |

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
    vocabulary_words ||--o{ vocabulary_examples : "seen in"
    vocabulary_words ||--o{ vocabulary_reviews : "reviewed in"
    books ||--o{ shared_chapters : shares
    books ||--o{ discussion_checkpoints : discusses
    books ||--o{ book_insight : concludes
    users ||--o{ wishlist_items : "wants to read"
    users ||--o{ friend_requests : "sends, gets"
```

## PII / GDPR map

| Table | Fields | Notes |
|-------|--------|-------|
| `users` | email, name?, picture?, google_subject?, apple_subject?, last_active_at, telegram_chat_id? | Primary PII; admins are `role = 'admin'`; the Telegram chat is where friend requests go |
| `user_refresh_tokens`, `password_reset_tokens` | user id + token hash | Sessions, reset codes |
| `reading_state`, `reading_sessions` | user_id | Behavioural |
| `vocabulary_words`, `vocabulary_examples`, `vocabulary_reviews` | user_id | Learning patterns |
| `annotations`, `shared_chapters`, `discussion_checkpoints`, `book_insight` | user_id | Annotations, assistant output |
| `mcp_access_keys`, `oauth_grants`, `device_authorizations`, `oauth_authorization_requests` | user id | Credentials |
| `llm_traces` | user_id?, prompt/response text (scrubbed before write) | `user_id` has no FK: account deletion does not delete the traces, and a merge keeps the guest's id. Their text goes after 30 d |
| `books`, `book_files` | user_id | Uploaded content + library |
| `wishlist_items` | user_id, titles | Books the reader wants to read |
| `telegram_links` | user_id, Telegram chat id | A copy from before `0019`; drops in S3b |
| `friend_requests` | two user ids, a book title | Social graph; a discoverable reader's name and picture show on the cards of books in the library |
| `books.origin` of a grant | the owner's user id and book id | Who lets whom read a book; the readers of a shared book see each other's name, picture and percent |
| `friendships`, `book_grants` | two user ids (and two book ids) | Copies from before `0020`; drop in S4b |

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
