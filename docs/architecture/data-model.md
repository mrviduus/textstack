# Data Model

The exact reference of the PostgreSQL schema `textstack_v2` ([ADR-031](adr/ADR-031-v2-schema.md)). It gives
every table, its columns that matter, its keys, who writes it and when its rows go. For the explanation with pictures,
read [How the database works](database.md). Column-level truth: [`database/migrations/`](../../database/README.md), the baseline
[`0000_baseline.up.sql`](../../database/migrations/0000_baseline.up.sql) plus every numbered migration
after it, read in order ([ADR-026](adr/ADR-026-sql-first-migrations.md)).

**Update this page in the same PR as any schema change.** A PR that adds, drops or reshapes a table
changes its row here.

## The schemas and their tables

15 app tables in 6 schemas ([ADR-039](adr/ADR-039-domain-schemas.md), migration 0033). The ledger
`public.schema_migrations` is not counted. The SQL in the code names every table with its schema, for example
`identity.users`. For an explanation with pictures, read [How the database works](database.md) first.

| Schema | Table | A row is |
|---|---|---|
| `identity` | `users` | one account: a reader, a guest (`is_guest`) or an admin (`role`) |
| | `sessions` | one credential of an account: a sign-in, a key, an assistant connection or a device-flow sign-in |
| `reading` | `books` | one book in one reader's library |
| | `book_files` | one exact file of a book (these bytes, this format) |
| | `reading_state` | where one reader is in one book |
| | `reading_sessions` | one stretch of reading time |
| | `annotations` | one highlight, note or bookmark |
| `words` | `vocabulary_words` | one word, with its review schedule |
| | `question_cards` | one question with its answer about a book, with its review schedule |
| `social` | `friend_requests` | one request between two accounts |
| `social` | `blocks` | one account blocked another |
| `assistant` | `shared_chapters` | one chapter that the reader gave to their assistant |
| | `discussion_checkpoints` | one saved stage of a talk about a book |
| | `book_insight` | one conclusion about a book or a chapter, of the assistant or the reader |
| `ops` | `llm_traces` | one call of the server to a language model (Explain, Translate) |

## The links between the tables

Every arrow is a foreign key. A child of a book points at it with two columns, `(user_id, book_id)`, so a row
cannot point at another account's book. `llm_traces` has no link: its `user_id` has no foreign key on purpose.

```mermaid
erDiagram
    users ||--o{ sessions : "user_id"
    users ||--o{ books : "user_id"
    users ||--o{ vocabulary_words : "user_id"
    users ||--o{ friend_requests : "from_user_id, to_user_id"
    users ||--o{ blocks : "blocker_user_id, blocked_user_id"
    users ||--o{ reading_sessions : "user_id"
    books ||--o{ book_files : "user_id, book_id"
    books ||--o{ annotations : "user_id, book_id"
    books |o--o{ reading_sessions : "user_id, book_id (SET NULL)"
    books ||--o{ shared_chapters : "user_id, book_id"
    books ||--o{ discussion_checkpoints : "user_id, book_id"
    books ||--o{ book_insight : "user_id, book_id"
    books ||--o{ question_cards : "user_id, book_id"
    book_files ||--o| reading_state : "user_id, book_id, file_id"
    book_files |o--o{ annotations : "file_id"
    book_files |o--o{ shared_chapters : "file_id"
    book_files |o--o{ discussion_checkpoints : "file_id"
    shared_chapters |o--o{ discussion_checkpoints : "shared_chapter_id (SET NULL)"
    users:::identity
    sessions:::identity
    books:::reading
    book_files:::reading
    reading_state:::reading
    reading_sessions:::reading
    annotations:::reading
    vocabulary_words:::words
    question_cards:::words
    friend_requests:::social
    blocks:::social
    shared_chapters:::assistant
    discussion_checkpoints:::assistant
    book_insight:::assistant
    classDef identity fill:#E3EBF3,stroke:#4A6D92,color:#202622
    classDef reading fill:#E1F1E7,stroke:#236447,color:#202622
    classDef words fill:#F6EED6,stroke:#8F6B1E,color:#202622
    classDef social fill:#F5E6EB,stroke:#9A4F6A,color:#202622
    classDef assistant fill:#EAE6F2,stroke:#6A5794,color:#202622
```

The colours are the schemas, as in [the guide](database.md): blue `identity`, green `reading`, yellow `words`,
pink `social`, violet `assistant`.

What happens to a child when its parent row is deleted:

| Link | When the parent goes |
|---|---|
| every `user_id` → `users` | the child goes (CASCADE) |
| `(user_id, book_id)` → `books` | the child goes (CASCADE); a reading session stays with `book_id = NULL` |
| `(user_id, book_id, file_id)` → `book_files` | `reading_state` goes (CASCADE). `annotations`, `shared_chapters` and `discussion_checkpoints` are not deleted: the database refuses to delete a file while they point at it. It checks this at the end of the transaction (DEFERRABLE), so an account delete that removes both works |
| `discussion_checkpoints.shared_chapter_id` | becomes NULL; the checkpoint stays |

Every composite link has `ON UPDATE CASCADE`: the guest-to-account merge moves rows by changing their `user_id`.

## Each table

### identity.users

One account. **Written by** `UserRepository`, `TelegramLinkRepository`, `WishlistRepository`,
`FriendRepository` (`discoverable`), `SessionTokenRepository` (a password reset), `AccountMergeRepository`.

| Column | Meaning |
|---|---|
| `email` | unique without case (`ix_users_email` on `lower(email)`); a guest has a made-up one |
| `password_hash`, `google_subject`, `apple_subject` | the ways in; each sign-in id is unique when set |
| `is_guest` | a guest account ([ADR-014](adr/ADR-014-guest-sessions.md)) |
| `role` | `reader` or `admin` |
| `tier`, `storage_used_bytes`, `storage_limit_override_bytes` | the plan and the space the files use |
| `credentials_reset_at` | the last password reset: a token issued before it is refused |
| `discoverable` | "Show me on book cards" (default false) |
| `telegram_chat_id`, `telegram_linked_at`, `telegram_code_hash`, `telegram_code_expires_at` | the linked Telegram chat, and the one-time link code |
| `wishlist` | the "Want to read" list, a JSON array |
| `kindle_email` | the Kindle address for "Send to Kindle" (…@kindle.com); null when none is saved |
| `last_active_at` | the last request (the guest cleanup reads it) |

**Goes away:** the account delete, the guest merge (the guest row), the guest cleanup.

### identity.sessions

One credential ([ADR-038](adr/ADR-038-one-sessions-table.md)). Only hashes are stored. **Written by**
`SessionTokenRepository` (reader and admin), `McpKeyRepository` (keys), `OAuthRepository` (assistant
connections), `DeviceLoginRepository` (device-flow sign-ins).

| `kind` | What it is | Columns it uses |
|---|---|---|
| `reader` | the app's sign-in on one device | `token_hash`, `previous_token_hash`, `family_id`, `expires_at`, `push_token` |
| `admin` | the admin panel's sign-in | the same |
| `mcp_key` | a key `tsk_…` for the reader's assistant | `name`, `prefix`, `last_used_at`, `revoked_at`; `expires_at` is infinity |
| `mcp_oauth` | an assistant connected by OAuth | `client_id`, `client_name`, `redirect_uri`, `resource`, `scopes`, `access_hash`, `access_expires_at`, `origin_code_hash`, `revoked_at` |

`status` is `active` for every credential. A device-flow sign-in is a `reader` row with its own path: `pending`,
then `approved`, then `active`; or `pending`, then `denied`. Until it is active, it has `device_code_hash` and
`user_code`, and no token. It has an account only when it is approved or active (`ck_sessions_device_login`).

`push_token` (NULL by default): the FCM token of the Android phone of a `reader` row. The app sends it with
`PUT /me/v2/push-token`. A refresh copies it to the new row; the same token is on one row only (another sign-in on
the phone takes it); the API clears it when FCM answers that the app is gone. A new friend request sends a push to
every live `reader` row of the receiver that has one. The index `ix_sessions_push_token` (not unique, only rows with a
token) finds a token's rows.

| Unique index | Why |
|---|---|
| `ix_sessions_token_hash` | one row per token |
| `ix_sessions_access_hash` | an assistant's access token is found by its hash on each call |
| `ix_sessions_origin_code_hash` | an OAuth code makes one assistant connection only |
| `ix_sessions_device_code_hash` | one row per device code |
| `ix_sessions_user_code` (while `pending`) | one waiting device-flow sign-in per user code |

**Goes away:** a sign-out deletes the row. A password reset deletes the reader and admin rows, and gives keys and
assistant connections a `revoked_at`. The daily cleanup deletes old rows (part 13 of [the guide](database.md)).

### reading.books

One book in one library. **Written by** `LibraryRepository`, `BookGrantRepository`, `PublicationRepository`, `AccountMergeRepository`.

| Column | Meaning |
|---|---|
| `id` | made by the app; unique together with `user_id` (`ak_books_user_id_id`) |
| `title`, `author`, `language`, `description`, `genre`, `published_year`, `tags` | what the reader sees |
| `title_key` | generated from `title` (#1875): lowercase, one kind of dash, quote and space, no subtitle after ":". The readers on a book card match by it. `TitleKey` in the search module makes the same key in C#. Index `ix_books_title_key` (live books only) |
| `description_lookup_at` | when the Worker may look the book up in Open Library for a description next (#1877): NULL never looked at; a claim sets it one hour ahead (a lease); `infinity` done. Index `ix_books_description_lookup` (only the books still to look up) |
| `cover_key`, `cover_updated_at` | where the cover is in `data/library`, next to the book's files |
| `origin` | JSON: `{"kind":"upload"}`, `{"kind":"clip", …}`, or `{"kind":"grant","ownerUserId":…,"ownerBookId":…}` |
| `checkpoint_saving_enabled` | a setting of the book that the apps sync; nothing on the server reads it now |
| `published_at` | since when the book is on the reader's public profile ([ADR-041](adr/ADR-041-public-profiles.md)); NULL private. Never set on a grant (`ck_books_published_at`); a removal clears it |
| `grant_mode` | on a grant: `together` lets the friend also read the owner's materials ([ADR-036](adr/ADR-036-friends-and-book-grants.md)); `book` or NULL, the book only. Never set on another book (`ck_books_grant_mode`); a revoke clears it |
| `removed_at` | set when the reader removes the book; the row stays and can come back |
| `revision`, `updated_at` | the sync: a write that names an old revision loses (409) |

A **grant** ([ADR-036](adr/ADR-036-friends-and-book-grants.md)) is a friend's `books` row with
`origin.kind = grant`. The unique index `ix_books_grant_owner_book_id_user_id` allows one live grant per friend
and book; the code allows 50 friends per book.

**Goes away:** `removed_at` hides it; only the account delete, the guest cleanup and the guest merge delete it.

### reading.book_files

One exact file of a book. **Written by** `LibraryRepository`, `BookGrantRepository`, `AccountMergeRepository`.

| Column | Meaning |
|---|---|
| `sha256`, `byte_size`, `original_name` | the fingerprint, the size and the name of the bytes |
| `format` | `epub`, `pdf`, `html`, `fb2`, `mobi`, `azw3` or `cbz` |
| `is_current` | the file that the reading screen opens; one per book (`ix_book_files_user_id_book_id`) |
| `server_storage_key` | where the bytes are in `data/library`; empty until the upload ends |
| `content_removed_at` | always empty now: the route that set it is gone (#2095) |
| `toc`, `page_count` | the chapters, sent by the reading screen ([ADR-033](adr/ADR-033-client-is-the-only-parser.md)) |

**Goes away:** with its book.

### reading.reading_state

Where one reader is in one book. The key is `(user_id, book_id)`: one row per reader and book. **Written by**
`ReadingStateRepository`, `AccountMergeRepository`.

| Column | Meaning |
|---|---|
| `file_id` | the file the position is in |
| `current_locator`, `book_fraction` | the position and the share of the book (0 to 1) |
| `frontier_locator`, `frontier_fraction` | the furthest point; never behind the position |
| `completed_at` | the reader finished the book |
| `revision`, `reset_revision` | a write names the revision it read; if the row changed since then, the write loses (409). `reset_revision` is the revision of the last "reset the progress", so the server can tell a writer that it lost to a reset |

The database checks every locator with `reading.is_locator()`.

**Goes away:** with its book file.

### reading.reading_sessions

One stretch of reading. The app's `client_session_id` is unique per reader, so a repeated write stores one
row. **Written by** `ReadingSessionRepository`, `AccountMergeRepository`.

Columns: `started_at`, `ended_at`, `duration_seconds`, `words_read`, `start_percent`, `end_percent`. When the
book is deleted, `book_id` becomes NULL and `deleted_book_sha256` remembers the file: the stats keep the minutes.

**Goes away:** with the account. The guest merge also deletes a guest's session that the account already has.

### reading.annotations

One highlight, note or bookmark (`color = 'bookmark'`). **Written by** `AnnotationRepository`,
`AccountMergeRepository`.

Columns: `selected_text`, `note_text`, `locator` (where in the file), `color`, `deleted_at`, `revision`. A row
with no locator and no file is an unanchored quotation.

**Goes away:** a delete sets `deleted_at`; the row goes with its book.

### words.vocabulary_words

One word. Unique per `(user_id, language, word_key)`. **Written by** `VocabularyRepository`,
`AccountMergeRepository`.

| Column | Meaning |
|---|---|
| `word`, `word_key`, `translation`, `definition` | the word, and its key without case |
| `stage`, `interval_days`, `consecutive_correct`, `next_review_at`, `last_reviewed_at` | the review schedule |
| `examples` | the sentences where the reader met the word, a JSON array |
| `last_review_operation_ids`, `last_review_sha256`, `last_review_stage_before` | the last 20 answers, so a repeated answer is not applied twice |
| `retired_at` | the reader knows the word; it leaves the reviews but stays |
| `deleted_at`, `revision` | the sync |

**Goes away:** a delete sets `deleted_at`; the row goes with the account.

### words.question_cards

One question and its answer about a book ([ADR-040](adr/ADR-040-question-cards.md)). The app calls
it a flashcard. **Written by** `QuestionCardRepository`, `LibraryRepository` (the delete of a book),
`AccountMergeRepository`.

| Column | Meaning |
|---|---|
| `book_id`, `chapter_key` | the book, and its chapter when the reader chose one |
| `question`, `answer` | plain text, at most 500 and 2,000 characters |
| `source` | who wrote it: `reader`, or `mcp` for the assistant |
| `stage`, `interval_days`, `consecutive_correct`, `next_review_at`, `last_reviewed_at`, `retired_at` | the review schedule, as for a word |
| `last_review_operation_id` | the last answer, so the same answer again is not applied twice |
| `revision` | +1 on each edit |

**Goes away:** the reader deletes it, or with its book. The row of a deleted book stays, so the delete of the book
deletes its cards in the same transaction.

### social.friend_requests

One request from `from_user_id` to `to_user_id`. **Written by** `FriendRepository`.

| Column | Meaning |
|---|---|
| `status` | `pending`, then `accepted` or `cancelled`; `decided_at` is set with the decision |
| `book_title`, `ol_work_key` | the book the request is about, when there is one |

Two accounts are **friends** while the pair has an accepted request. Two unique indexes allow one pending and one
accepted request per pair, in either direction. An account cannot send a request to itself.

**Goes away:** with either account.

### social.blocks

One reader (`blocker_user_id`) blocked another (`blocked_user_id`). **Written by** `FriendRepository`.

While the row is there, neither finds the other on a book card or in the search, and no friend request goes between them.
The block also ends the friendship and the grants between the two
([ADR-036](adr/ADR-036-friends-and-book-grants.md), section 8).

**Goes away:** the blocker ends the block, or with either account.

### assistant.shared_chapters

One chapter that the reader gave to their assistant: a copy of its text (`chapter_text`) and of the reader's notes
(`notes_snapshot`) at that moment. `operation_id` is unique per reader. **Written by** `SharedChapterRepository`,
`AccountMergeRepository`.

**Goes away:** the reader deletes it, or with its book.

### assistant.discussion_checkpoints

One saved stage of a talk: `topic`, `reader_thoughts`, `assistant_suggestions`, `conclusions`, `open_questions`
(JSON arrays; at least one has an item). It can name a chapter and a shared chapter. `operation_id` is unique per
reader. **Written by** `CheckpointRepository`, `AccountMergeRepository`.

**Goes away:** the reader deletes it, or with its book.

### assistant.book_insight

One conclusion about a book (`chapter_slug` NULL) or a chapter. `source` tells who wrote it: `mcp` (an assistant)
or `reader` (a note of the reader, #1959). One per book, source and chapter
(`ix_book_insight_user_id_book_id_source_chapter_slug`), so a note of the reader never replaces the assistant's. **Written by** `BookInsightRepository`, `AccountMergeRepository`.

**Goes away:** the reader deletes it, or with its book.

### ops.llm_traces

One call of the server to a language model (the features Explain and Translate): `feature_tag`, `model_id`, `tokens_in`, `tokens_out`, `cost_usd`, `latency_ms`, and the
text (`system_prompt`, `messages_json`, `response_text`, scrubbed before the write). **Written by**
`LlmTraceWriter`.

`user_id` has no foreign key: the trace stays after the account delete, for the cost history.

**Goes away:** never as a row. The daily cleanup removes the text after 30 days.

## Who writes which table

A repository file names the tables of one schema only (ADR-034 rule 6). These files join schemas on purpose,
each for its reason in [ADR-039](adr/ADR-039-domain-schemas.md): `AccountMergeRepository*`, `FriendRepository`,
`BookGrantRepository`, `LibraryRepository`, `UserRepository`.

## PII / GDPR map

| Table | Fields | Notes |
|-------|--------|-------|
| `users` | email, name?, picture?, google_subject?, apple_subject?, last_active_at, telegram_chat_id?, kindle_email?, wishlist (titles) | Primary PII; admins are `role = 'admin'`; the Telegram chat is where friend requests go |
| `sessions` | user id + token hash; an assistant's name and redirect URI; a phone's push token | Sign-ins, keys, assistant connections, device-flow sign-ins |
| `reading_state`, `reading_sessions` | user_id | Behavioural |
| `vocabulary_words` | user_id, examples (sentences from books) | Learning patterns |
| `question_cards` | user_id, question and answer | Text the reader wrote |
| `annotations`, `shared_chapters`, `discussion_checkpoints`, `book_insight` | user_id | Annotations, assistant output |
| `llm_traces` | user_id?, prompt/response text (scrubbed before write) | `user_id` has no FK: account deletion does not delete the traces, and a merge keeps the guest's id. Their text goes after 30 d |
| `books`, `book_files` | user_id | Uploaded content + library |
| `friend_requests` | two user ids, a book title | Social graph; a discoverable reader's name and picture show on the cards of books in the library |
| `blocks` | two user ids | Who blocked whom; only the blocker sees it |
| `books.origin` of a grant | the owner's user id and book id | Who lets whom read a book; the readers of a shared book see each other's name, picture and percent |

**Guest users**: `users.is_guest = true` ([ADR-014](adr/ADR-014-guest-sessions.md)). The daily cleanup
(`RetentionCleanupWorker`) deletes a guest that holds nothing after 30 days with no activity. It deletes a guest
with data after 90 days, counted from 2026-11-24. **Account deletion**: `DELETE /me/account` (`AccountEndpoints.cs`) deletes
the `users` row; every owned table cascades from it, and the API then deletes the account's files.

## Migrations

Plain SQL `up`/`down` files in `database/migrations/`, applied only by the `migrator` container
([ADR-021](adr/ADR-021-migrations-owned-by-the-migrator.md), [ADR-026](adr/ADR-026-sql-first-migrations.md));
a schema behind the Api's build shows as `/health/ready` 503. How to add one: [database/README.md](../../database/README.md).

## See also

- [../internal/ops/backup.md](../internal/ops/backup.md) — backup + restore drill
