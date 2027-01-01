# ADR-036 — Friends and book grants

**Status:** Accepted · **Date:** 2026-12-03 · **Builds on:** [ADR-031](ADR-031-v2-schema.md) (`books`, `book_files`), [ADR-033](ADR-033-client-is-the-only-parser.md) (the server keeps the book file, not its text), [ADR-014](ADR-014-guest-sessions.md) (guest policy) · **Issues:** #1758 (friends), #1763 (grants)

**Note (#1771, 2026-12-03):** the screens now say "Who reads this book", "Add friend", "Accept" and "Decline".
The older words below ("Readers", "Read together", "Friends"/"Cancel") name the same actions.

**Note (#1777, slice S4, 2026-12-03):** grants and friendships are derived facts now. Two accounts are friends while
the pair has an accepted `friend_requests` row. A grant is the friend's `books` row with `origin.kind = grant`. The
code no longer uses the tables `friendships` and `book_grants`; migration `0021` drops them one deploy later. Updated for the
derived model: the guard table in section 4 (the rows "At most 50 live grants per book", "The owner can take a grant
back at any time" and "The owner removes the book or the account") and the Consequences. Sections 2 and 3 still name
the two tables as they were first built.

**Note (#1801, owner decision 2026-12-04):** a friend can ask for a book: "Ask to read" on the friend's row of a book
card sends a request for that book (a `friend_requests` row between friends; its accept is stored as cancelled, so one
accepted row per pair stays the friendship). The accept shares the book, as below.

**Note (#1798, owner decision 2026-12-04):** accepting a friend request that names a book also lets the sender read
the receiver's own book of that title: the same grant as "Who can read" (at most 50 readers, revoked there). A request
with no book still makes only friends. Before this, nothing told the owner about the second step, and no grant was
ever made on production.

**Note (owner decisions 2026-12-30):** friends see each other's progress only in a book that they share, on the book
card too. Assistant credentials (connect keys and OAuth tokens) cannot use the friends and grants routes: only the
reader makes friends and shares books. The screens and the Telegram message say what an accept shares before the
reader accepts. The book page offers no "Download the file" for a granted book; the grantee still reads the file, so this is a
choice of the screen and not a protection of the file. A friend follows "Show me on book cards" as any other reader: with
the switch off, no friend finds the reader's titles through the search, the book card, the counts or "Ask to read".

**Note ([ADR-041](ADR-041-public-profiles.md), 2026-12-30):** a reader with a public profile also gets friend requests
from that page, with "Show me on book cards" off. Such a request names no book and shares none.

**Note (owner decision 2026-12-31):** the limit of readers per book goes from 5 to 50. It is a safety limit: it stops a
book from going to an open group. A user can make 100 grant changes per day, so one book can get all its readers in a day.

## Context

Readers want to read a book together: find another reader of the same book, become friends, let the
friend read the book, and see where the other reader is.

TextStack has no public catalog ([ADR-027](ADR-027-retire-public-catalog.md)). Every book is a file
that one reader added. To let a second reader read that file is a legal risk. TextStack must not become
a place that hands books to strangers. So the design must keep each share small, visible, explicit
and easy to take back.

## Decision

### 1. Readers find each other through a book card

The book card (an Open Library work) shows "Readers": accounts with a live book of the same title.
A reader shows there only after they turn on "Show me on book cards" on the Profile tab
(`users.discoverable`, off by default, migration `0016_friends`).

### 2. Friends come from a friend request

"Read together" on a book card sends a friend request (`friend_requests`). The receiver accepts or
cancels the request in the profile, or with the [Friends] [Cancel] buttons in Telegram, if Telegram is
connected. An accepted request makes one `friendships` row per pair. Friends are for accounts only:
a guest gets 403.

### 3. A grant is a book row of the friend that points to the owner's stored file

The owner of a book checks a friend in "Who can read" (the book menu). The server then writes, in one
transaction (migration `0017_book_grants`):

- a `book_grants` row: owner, owner's book, grantee, grantee's book, `granted_at`, `revoked_at`;
- a `books` row of the grantee: title, author, language and cover key copied from the owner's book,
  with `origin = {"kind":"grant", …}`;
- a `book_files` row of the grantee that copies the owner's current file row, with the same
  `server_storage_key`.

A second grant of the same book to the same friend brings the friend's removed row back, with its place, highlights
and notes, when the file is the same (owner, 2026-12-30). The flashcards come back too, unless the friend removed
the book: that removal deletes them.

The server makes no copy of the bytes. Both rows point at one stored file. Because the grantee has a
normal `books` row, the library feed, the download check, reading state, highlights and Android offline
reading work with no change.

The reading screen of a shared book shows the other readers in its top line: "{name} · {N}%"
(`GET /me/v2/books/{id}/companions`). Each reader's percent comes from their own book row. If the
request fails or the phone is offline, the top line shows nothing. The request never blocks reading.

### 4. The legal guards

| Guard | Where the code holds it |
|---|---|
| Visibility on book cards is opt-in and off by default | `users.discoverable DEFAULT false` |
| Only the owner grants, only to a friend, one explicit check per friend | `PUT /me/v2/books/{id}/grants/{friendUserId}`: 404 if not a friend or not the caller's own book |
| At most 50 live grants per book | checked in the insert SQL, under the lock of the owner's book row: it counts the friends' live `books` rows of that book; 409 `grant_limit` |
| The owner can take a grant back at any time | `DELETE …/grants/{friendUserId}`: the grantee's book gets `removed_at` and stops naming the owner's file and cover |
| A grantee cannot share further | a granted book has no "Who can read"; its grant and file-replace calls return 404 |
| The quota counts only for the owner | the quota query skips grant rows |
| The owner removes the book or the account: the grants go too | an explicit revoke in the same transaction: `LibraryRepository.RemoveAsync`, `UserRepository.DeleteAsync`. No database FK ties a grant to the owner's book (#1777). The friend's book is held by the FK of its own `books` row to the friend |
| Terms and DMCA | Terms: the reader answers for the books they share. A DMCA removal of a book also removes its grants. |

When a grantee's book gets `removed_at`, the next full Android sync hides the book and deletes its file from the phone. If the
book is open, the file goes with the first full sync after the close. The place, the highlights and the notes stay. A phone
with no network keeps the file until it syncs.

### 5. "Read together": the owner opens their materials (2026-12-30)

A grant has a mode, in `books.grant_mode` on the friend's row (migration `0045`). The owner chooses
it for each friend in "Who can read" (2026-12-31): "Book only" or "Read together". A new check is always "Book only".

| The friend can read | `book` | `together` |
|---|---|---|
| The book file, the cover, the contents, the owner's percent | Yes | Yes |
| The owner's highlights with their notes, chapter and book notes, saved insights | No | Yes |
| The owner's flashcards: question and answer | No | Yes |
| The review schedule, bookmarks, the exact position, reading times | No | No |
| Checkpoints, shared chapters, the question to the assistant, saved words, other books, other friends | No | No |

- **Every earlier grant is `book`.** An empty mode means `book`. No friend gets more access without a new choice of the
  owner. An accepted request always gives `book`.
- **It is one-way.** The choice of the owner opens only the owner's materials. The friend's materials need the friend's
  own consent, and no such choice exists today.
- **One check, on every read.** `GET /me/v2/books/{id}/shared-materials` answers only when all of these are true: the
  book is the caller's live grant, its mode is exactly `together`, the owner's book is live and their own, and the two are
  friends. Otherwise it answers 404. The check is a part of each SQL query (`BookGrantRepository.Opened`).
- **A revoke clears the mode.** A second grant is `book` until the owner chooses again.
- **The answer has its own shape.** It lists its fields one by one. A new field needs a change of this ADR. It is
  `no-store`, and the app must not write it to the device.
- **The view of the friend** is a tab with the name of the owner on the book page (`FriendMaterials.tsx`). It is read only,
  online only, and in memory only. The page asks the server again at each change of the tab. The friend writes own notes and
  flashcards on the same book, in the usual tabs.
- **In the reading screen too (2026-12-31), off until the friend turns it on.** The switch is in the reading settings, for
  each book on each device. The highlights of the owner then show as a frame in the text (`friendHighlights` of the reader
  page), and a tap shows the note, read only. The owner's notes show in the Notes tab. For this, a highlight in the answer
  has its place in the EPUB (`cfi`), and nothing more of its locator. The reader page draws them only: they never enter the
  friend's own highlights, `store` or sync. An open book keeps them until it closes, the network goes, or the switch
  changes: a change of the mode reaches it then.
- **A column, not a key in `origin`.** The mode is a permission, so the database checks its values.

A friend can copy a text or take a screenshot. The screens must not promise that a change of the mode undoes that.

### 6. The invite link (2026-12-31)

Two people who know each other had no direct way to be friends. A request reached only a reader on book cards or with a
public book. Now each account can have one *invite link* (`users.invite_code`, migration `0046`).

- **The link gives the right to ask, not a friendship.** The other person sends a friend request, and the reader decides.
  People can pass a link on, so the link alone must not make friends. It names no book and shares none.
- **It shows the name and the photo only** (`GET /invite?code=`, no sign-in, `noindex`, `no-store`). A new field needs a change
  of this ADR first. A link that is off and a link that never was give the same 404.
- **The reader makes it with a tap and can turn it off** (`PUT` and `DELETE /me/v2/friends/invite`). The next tap makes a new
  code. A guest and an assistant cannot use these routes.
- **The code is not the account id.** After a leak, a new code replaces it. The code is after the `#` of the page address and in
  the query of the API call. The access log of nginx keeps neither.
- **No end date and no limit of uses.** Ceiling: a leaked link brings requests until the reader turns it off. Each sender
  has 10 requests a day, and a decline stops that sender for 30 days.
- On Android, the link opens the browser. An app link needs a change of the manifest and a Play release.

### 7. Messages, and the welcome of the founder (story 19)

(owner, 2026-12-31)

- TextStack writes to the reader; the reader does not answer, and readers do not write to each other. A chat needs
  moderation, blocking and reports. It is not part of this.
- The texts are in the app, each with a rising id. The database keeps one number for each account:
  `users.messages_read_through`, the last message opened. So a message is read on all devices, and there is no table of
  messages. Null means an account from before the messages: it gets no welcome.
- The founder is the account with the email of `FOUNDER_EMAIL`. With no value or no such account, there are no messages.
  Make the account before you set the value.
- The welcome names the founder's book collection, with a link, only when the founder has a public profile. The link shows
  the published books; it opens no book file.
- The welcome makes no friendship by itself. The reader taps "Add … as a friend". This is a friend request with no book,
  and the server accepts it at once for the founder, with no Telegram message and no push. A request that names a book
  waits for the founder, as for any reader.
- Ceiling: the founder's friends list grows with each such tap, and `GET /me/v2/friends` sends all of it. The founder's
  profile needs pages when that is slow. The admin number of new friends does not count these pairs.

### 8. Block and report (2027-01-01)

Readers see the names, the photos and, in "Read together", the notes of each other. So each reader needs a way to stop
another one, and a way to tell us.

- **A block is one row** (`social.blocks`, migration `0048`). It works both ways: neither finds the other on book cards or
  in the search, and no request goes between them. `FriendRepository.BlockedSql` is the one rule. A new query that shows a
  reader to another reader must use it.
- **A block ends what was there**: the friendship, the requests that wait, and the grants both ways, in one transaction. To
  end the block brings none of it back.
- **The blocked reader is not told.** A request answers 404, as for a hidden reader.
- **A report is an email to the founder** (`FOUNDER_EMAIL`, `POST /me/v2/reports`, 10 a day). It has both names, both
  account ids, the reason and the words of the reader. No table: when the email does not go, the answer is 503 and the
  reader sends it again. A report blocks nobody by itself.
- **It is next to each reader** (`ReaderSafety`): the friends and the requests, the book card, the public profile, the
  invite, and the tab with the notes of a friend.
- Ceiling: a public profile and an invite link need no sign-in, so a blocked reader who has the link still sees the page.
  The request from there is refused.
- Ceiling: the founder answers a report by hand. There is no screen for reports and no tool to close an account.
- Ceiling: a block is for one account, not for a person.

## Simplifications and their ceilings

- **Title match in SQL.** The "Readers" query compares the trimmed title (and the author, if both
  have one) with no case. No Worker matcher and no link table. Ceiling: a book with another title
  spelling does not match.
- **No outbox for notifications.** The Telegram message for a friend request goes at once, best
  effort. The in-app list is the record. Ceiling: if Telegram is down, the message is lost.
- **The grantee keeps the old file.** If the owner replaces the book file, the grantee's `book_files`
  row still points at the old stored file. The byte sweeps keep a stored file while any live row
  points at it. Ceiling: the grantee reads an old version until the owner takes the grant back and gives it again.
  Since #2095 no route replaces a file, so this case cannot occur.
- **Only a stored file can be shared.** If the server holds no bytes of the book's current file, the
  grant call returns 404 `no_content`. Ceiling: a book that stays only on a phone cannot be shared
  until the owner syncs its file.
- **Percent only.** The top line shows a percent, not a chapter title. Ceiling: two readers see how
  far, not where.

## Options rejected

- **Copy the file to the friend.** Simple reads, but each grant doubles the bytes and the quota. A copy
  also lives on after the owner revokes the grant or removes the book. That breaks the guards.
- **Share links for anybody.** A link works for strangers and can be passed on. TextStack then hands
  books to people the owner never chose. That is the legal risk this design avoids. The invite link (section 6) opens no book.
  Changed by the owner on 2027-01-01: [ADR-042](ADR-042-book-links.md).
- **Invites by email.** These need an email sender, bounce handling and accounts that do not exist
  yet. The book card and the friend request already connect two readers who read the same book.

## Consequences

- Friends and grants added three tables (`friend_requests`, `friendships`, `book_grants`) and one
  column (`users.discoverable`). The existing book code needs no change for a grantee to read.
- Since S4 (#1777, migration `0020`), grants and friendships are derived: friends are the accepted
  `friend_requests` (one per pair, a unique index), and a grant is the friend's `books` row
  (`origin.ownerBookId`, two indexes). Migration `0021` drops `friendships` and `book_grants`.
- No database FK ties a grant to the owner's book any more. The guard is the explicit revoke on the
  owner's removal and account delete. A new removal path must call `BookGrantRepository.Revoke` too.
- A stored file can now have more than one `book_files` row. Every byte sweep must check all live
  rows before it deletes a stored file.
- The owner's removal path must remove the grantees' books in the same transaction. A new removal
  path (for example, an admin DMCA tool) must do the same.
- To remove a friend (owner, 2026-12-30) deletes the requests of the pair and ends the grants between the two, in one
  transaction (`FriendRepository.RemoveAsync`). There is no `ended` status: no code reads the history of a friendship,
  and a deleted row needs no migration and cannot come back as a friendship in a rollback. A grant locks the accepted
  request, so a grant in progress never stays after the removal.
