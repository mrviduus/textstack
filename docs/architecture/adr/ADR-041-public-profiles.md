# ADR-041 — Public profiles by link

**Status:** Accepted (owner, 2026-12-30); built (migration 0044, #2164; then the screens) · **Date:** 2026-12-30 · **Builds on:** [ADR-036](ADR-036-friends-and-book-grants.md) (friends and book grants), [ADR-039](ADR-039-domain-schemas.md) (domain schemas) · **Not a return of:** the public catalog ([ADR-027](ADR-027-retire-public-catalog.md))

## Context

A reader wants to show other people what they read, with one link. Today every route that tells something about a
reader needs an account.

TextStack has no public catalog. Each book is a file that a reader added, and a file must never go to a stranger. So
the reader needs a page that shows **which** books they chose, and nothing that opens a book.

## Decision

### 1. The reader publishes one book at a time

`reading.books.published_at` says when the reader put the book on their *public profile*. It is empty for every book
until its reader publishes it. There is no "publish all", and "Show me on book cards" (`users.discoverable`)
publishes nothing.

- `PUT /me/v2/books/{bookId}/publication` publishes the book. `DELETE` takes it back. The two are idempotent.
- Only an account can publish. A guest gets 403 `account_required`, and an assistant gets 403 `insufficient_scope`.
- Only the reader's own live book can be public. A book from a friend (a grant) cannot: a CHECK in the database
  refuses it too.
- A book that the reader removes is private again. It stays private when it comes back.

### 2. A profile is public while it has a published book

There is no second switch. `GET /profiles/{userId}` needs no sign-in and gives only this:

| Public | Never public |
|---|---|
| the name and the photo of the reader | the email |
| the title, the author and the cover of each published book | the book file, the description, the tags |
| | the reading progress, the highlights, the notes, the words, the flashcards, the insights, the checkpoints |
| | the friends, "Want to read", the other books, and how many there are |

A new public field needs a change of this ADR first. A test compares the whole list of fields.

### 3. By link only

- No route lists the profiles, and no search finds one. The link has the id of the account, a random UUID.
- Every answer has `X-Robots-Tag: noindex`, so search engines do not keep it.
- "No such reader" and "nothing published" are the same 404. The answer does not tell that an account exists.
- The routes have a rate limit for each IP address (`public-profile`, 300 per minute).

### 4. A book taken back goes at once

The profile is `no-store`. A cover stays in the browser of a visitor for 5 minutes at most, and no shared cache may
keep it (`private, max-age=300`). TextStack cannot take back a copy or a screenshot that a visitor made.

### 5. A public book gives no access

Publication is not a grant. A visitor, a friend and a new friend see the title and the cover only. To let a friend read
the book, the owner uses "Who can read", as before.

### 6. "Connect" is a friend request that shares nothing

A public profile takes friend requests also when "Show me on book cards" is off. Such a request names no book: the
server drops the title for a reader who is not on book cards, so a request cannot find out which private books the
reader has. "Connect" also shares no book of the visitor. When the other reader asked first and named a book, the page
sends the visitor to that request, where the text says what an accept shares.

### 7. The reader sees the page before it is public

The menu of a book shows a preview with the name and the photo. The name of a Google account is often a full name.

## Alternatives rejected

**A. A table `published_books`.** The fact belongs to one book and has one value, so it is a column. A table also needs
its own rule for a removed book.

**B. A switch "My profile is public".** Then a profile can be public and empty, and the reader has two places to check.
The published books are the switch.

**C. A chosen name in the link (`/@name`).** It needs a rule for unique names, for a change of name and for names that
pretend to be another person. A later change can add it; the id stays valid.

**D. A static page or a page for search engines.** The owner decided on a link with `noindex`.

## Consequences

- One nullable column and a CHECK. No existing row changes, so nothing is public after the deploy.
- The two `GET /profiles/…` routes are the first public routes that give data of a reader. `routes.public.txt` lists them.
- The id of the account is in the link. It opens nothing by itself: every other route needs a sign-in.
- The library feed has `publishedAt`, so each device of the owner can show what is public.
- The privacy policy and the help pages changed with the screens.
- Rollback: revert the code. An older API ignores the column and has no public route. The down migration drops the
  column, and which books were public is lost.
