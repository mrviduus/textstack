# ADR-040 — Question cards of the reader

**Status:** Accepted (owner, 2026-12-24); step 1 is built (#2118, migration 0043), and step 2 (#2121) · **Date:** 2026-12-24 · **Builds on:** [ADR-031](ADR-031-v2-schema.md) (the V2 schema), [ADR-039](ADR-039-domain-schemas.md) (domain schemas), [ADR-014](ADR-014-guest-sessions.md) (guest sessions) · **Not a return of:** [ADR-016](ADR-016-chapter-review-lives-in-book-insight.md) (chapter review)

## Context

The page of a book has a **Review** tab. Today it reviews the saved words of the book (#2113).

The owner wants a second kind of card there: a question and an answer that the reader makes on purpose.
Example: "Why do payment systems need idempotency?" with the answer "To avoid two charges when a request
runs again."

Nothing stores this today:

- `words.vocabulary_words` has one row for each reader, language and word. A question is not a word: it has no
  language key and no translation. Its text can be long.
- `assistant.book_insight` keeps one insight of each source for each chapter. A book needs many questions.
- `review_question` is gone (migration 0012). An assistant made those questions as a part of a chapter
  review. The reader did not choose them. The owner retired that feature.

## Decision

### One new table

`words.question_cards`, in the `words` schema, because the review owns it:

| Column | Notes |
|---|---|
| `id`, `user_id` | The client makes the id, as for a word. |
| `book_id` | Required. A card always comes from a book. |
| `chapter_key` | Optional. Empty when the chapter is not known: TextStack never guesses. |
| `question`, `answer` | Plain text, not empty, with a limit (500 and 2,000 characters). |
| `source` | `reader` or `mcp`: who wrote the card. |
| `stage`, `interval_days`, `consecutive_correct`, `next_review_at`, `last_reviewed_at`, `retired_at` | The schedule, as for a word. |
| `last_review_operation_id` | The last answer, so the same answer again is not applied twice. |
| `created_at`, `updated_at`, `revision` | As for a word. There is no `deleted_at`: only the offline sync needs it, and the cards are online. A delete deletes the row. |

### Rules

1. **One schedule logic.** `SrsEngine` calculates the next review of a card, as it does for a word. It takes numbers, not a
   word, so it does not change.
2. **One reader.** Every query has `user_id`. A friend who reads a shared book sees no cards of its owner. One exception
   (2026-12-30): when the owner chooses "Read together" ([ADR-036](ADR-036-friends-and-book-grants.md) section 5), that
   friend reads the question and the answer. The friend never sees the schedule and cannot change a card.
3. **On purpose only.** The reader writes a card, or asks the assistant for it. TextStack makes no cards by itself.
4. **A deleted book deletes its cards.** The row of a
   deleted book stays (`books.removed_at`), so the delete of the book deletes the cards in the same transaction. The
   foreign key `(user_id, book_id)` deletes them with the account.
5. **A guest who signs in keeps the cards.** The account merge moves them with the book.
6. **An edit keeps the schedule.** A new wording is the same card. `revision` finds two edits at the same time.
7. **A repeated save makes no second card.** The id from the client is the key.
8. **No types and no tags.** "Interview preparation" is a use of the cards, not a kind of card.

### Order of work

1. The table, the API and the Review tab: write, edit, delete and review a card. Web and Android, online.
2. The assistant works with the cards over MCP. The owner decided on 2026-12-24 that it can do everything: list, add,
   edit and delete. That is four new tools (25 → 29). Both assistant listings need a new review.
   - It adds cards only after the reader agrees, and deletes them only when the reader asks. A delete has no undo.
   - One call holds up to 100 cards, saved all or none. A book has no limit.
   - The server makes the id of each card from the operation id and the card, so a retry adds nothing. A retry after the
     reader deleted the card adds it again.
   - The route of the assistant sets `source` to `mcp`, and the app shows "From the assistant".

Offline review is not in this decision. The review of words needs the network today, and the cards follow it.

## Alternatives rejected

**A. A question as a row of `vocabulary_words`.** It needs no table. But the row is unique by language and word. The
inline translations, the word list and the word tools of the assistant would all show questions as words.

**B. Questions inside `book_insight`, as JSON.** An answer changes the schedule of one card. A write of the whole insight
for each answer loses changes when two devices answer at the same time. ADR-016 rejected this for the same reason.

**C. One table for words and questions with a `kind` column.** It is one schedule table, but half of the columns are empty
for each kind. A move of the saved words has a risk with no gain.

**D. No schedule: a list to read again.** It is smaller. But then the Review tab has two different meanings of "review".

## Consequences

- One migration (a new table, no change of old rows), one repository, one merge step, and tests for each.
- The database has 14 app tables, not 13.
- `docs/architecture/database.md`, `data-model.md` and the glossary change in the same PR as the table.
- Rollback: the down migration drops the table with its cards. The words do not change.

## Decisions of the owner (2026-12-24)

1. **Name.** The app shows the new cards as **Flashcards**. The saved words get the name **Vocabulary** back, so the
   rename of #1962 is reversed. Only labels change: every saved word and its review state stay. The labels of the words
   change before the first question card ships, so two things never have one name. Code and docs say "question card".
2. **A deleted book.** Its cards go too. The confirmation text says so. A saved word stays, as it does today.

The owner said "yes" to the code of step 1 on 2026-12-24.
