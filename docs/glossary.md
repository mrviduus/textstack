# The words of TextStack

**Agreed with the owner on 2026-11-12 (#1251).** One word for one thing. The same word in the app, in the docs, in the changelog
and, in time, in the code.

The words come from [the stories](stories/index.md). Read those first.

How to read an entry:

- The heading is the word to use.
- **Not** lists words that mean the same thing and must not be used for it.
- **In code** is the technical name you will meet today. It is a map, not a second word: do not use
  it in text for readers.

## People

### Reader

The person who reads. Never the screen and never the app.

Not: user, learner.

### Guest

A reader with no account. A guest is still a real reader, with their own books.

Not: anonymous user, visitor.

### Assistant

The reader's own AI helper, outside TextStack. It reads what the reader shares and saves insights.

Not: AI, bot, connector, client.

### Contributor, maintainer

A contributor offers a change to TextStack. A maintainer accepts it.

## Things

### Book

One book in a reader's library. The reader **adds** a book.

Not: upload (as a thing), user book, my book, document.
In code: `books`. The old code says `UserBook`; it goes away with the move.
Note: the app still says "upload". The app text has not changed yet.

### Book file

The file a book is made from: EPUB, PDF and the other formats.

Not: original, source.
In code: `book_files`.

### Library

All the books of one reader. Not the app: the app is TextStack.

Not: my books, collection.

### Shelf

A name that the reader puts on books, to group them, for example "Philosophy". A book can be on many
shelves. The reader picks a shelf in the library to see only its books.

Not: tag, label, collection.
In code and in the MCP tools: `tags`, `tag_my_books` (the names stay).

### Reading screen

The screen where a book is read.

Not: reader, reader screen, reading view, viewer.

### Chapter

One part of a book, as the book's own contents list names it. The reader sees a chapter by its title.

Not: section, part.
In code: `chapter_key`. `chapter_number` only sorts chapters; it is never shown.

### Contents

The list of a book's chapters on the reading screen. The reader jumps to a chapter from it.

Not: TOC, table of contents, chapter list.
In code: `toc`.

### Reading settings

How the reading screen looks on this device, for example the theme and the text size.

Not: preferences, options.
In code: `useReaderSettings`.

### Search

**Search in the book** finds words in the open book. **Search the library** finds a book in the library.

Not: find, lookup.
In code: `ReaderSearch`, `useLibrarySearch`.

### Listen

The reading screen reads a passage or a word aloud.

Not: TTS, text to speech, read aloud, speech.
In code: `tts`, `useTts`.

### Finished

The status of a book the reader read to the end, or marked as read. The three statuses are
**not started**, **reading** and **finished**.

Not: completed, done, read (as a status).
In code: `useLibraryStatus`, `completedAt`.

### Reading stats

How much the reader read: minutes for each day, on the profile.

Not: statistics, analytics, streaks.
In code: `/me/v2/stats`, `ReadingStatsSection`.

### Reading position

Where the reader is in a book right now.

Not: location, place, locator.
In code: `reading_state`.

### Progress

How far the reader got in a book: the furthest point read. It never moves back.

Not: reading position. They are two things. Going back ten pages changes the position, not the
progress.

### Highlight

A passage the reader marked, with a colour.

Not: annotation, mark, selection.
In code: `annotations`.

### Note

Words the reader writes on a highlight. A note always belongs to a highlight.

Not: comment, annotation.

### Bookmark

A place in a book the reader chose to find again. A reader can have many in one book.

Not: reading position. The reading position says where to continue; there is one per book and it
moves by itself. Not a highlight either.
Note: bookmarks are their own feature on the reading screen (#1314).

### Word

One word the reader saved, with the sentence and the book it came from.

Not: saved word, card, term, entry.
In code: `vocabulary_words`.

### Vocabulary

All the words of one reader. It has the same name in the app, in the docs and in the code.

Not: saved words, your words, dictionary, word list, flashcards.
In code: `vocabulary`, the route `/vocabulary`.

### Flashcard

A question and an answer about a book, from the reader or their assistant (ADR-040). It has the review schedule of a word, and it is
deleted with its book.

Not: question, quiz, saved word.
In code: `question_cards`, `QuestionCard`.

### Review

Practising words or flashcards so they stay.

Not: study, quiz, training. And not "chapter review": that is a chapter insight.

### Explanation

A short text that says what a word means in this book.

Not: definition, gloss.

### Translation

The word in the reader's own language. A different thing from an explanation.

### Insight

A conclusion or a summary of a book or a chapter. It can be edited: a better one replaces the old
one. An insight about one chapter is a **chapter insight**. The assistant writes insights; the reader
writes a **note** (an insight with source `reader`). Each chapter can have one of each.

Not: checkpoint, chapter review.
In code: `book_insight`, and the assistant tool `save_insight`. A note: `source = 'reader'`, route `POST /me/v2/books/{id}/notes`.

### Checkpoint

A saved stage of a conversation between the reader and their assistant: what they thought, what
they concluded, what is still open. New checkpoints are added; earlier ones stay as they were.

Not: insight. An insight is rewritten; a checkpoint never is.
In code: `discussion_checkpoints`.

### Shared chapter

A chapter the reader chose to show to their assistant. Sharing one chapter shares no other.

In code: `shared_chapters`.

### Key

What the reader gives their assistant, once, to open their library.

Not: connect key, access key, token, API key.

### Account

What a reader creates to keep their library on more than one device.

Not: profile, library card, user.

### Public profile

The page that anyone with its link can see: the reader's name, photo and published books. A reader **publishes** a
book to show it there, and **takes it back** to hide it. A published book shows its title, author and cover. Nobody can
read it there.

Not: public library, public page; share (a reader shares a book with a friend, who can then read it).
In code: `books.published_at`, `/profiles/{userId}` (ADR-041).

### Invite link

The personal link of a reader, for somebody they know. It shows the name and the photo of the reader, and lets the other
person send a friend request. It opens no book.

Not: referral link, book link.
In code: `users.invite_code`, `/invite#<code>` (ADR-036).

### Book link

The link of a reader's own book, for a chat. Anyone who has it can read the book and download the file, with no account. It shows the name and the photo of the reader who sent it.

Not: share link, public link; invite link (it opens no book).
In code: `BookLinkService`, `/b?k=<key>`, `/shared#<key>` (ADR-042).

### Block

A reader stops another reader: the two do not find each other, and send each other no friend requests. To **unblock** ends it.

Not: ban, mute; remove a friend (the two can still find each other).
In code: `social.blocks`, `components/friends/ReaderSafety.tsx` (ADR-036).

### Report

What a reader tells TextStack about another reader. It goes to the founder by email. It blocks nobody.

Not: feedback (about the app), complaint.
In code: `POST /me/v2/reports`, `ReportService.cs` (ADR-036).

### Message

A text from TextStack to the reader, on the profile. Nobody can answer it. The first one is the welcome of the founder.

Not: chat, notification (a push or a Telegram text about a friend request), What's new (the page with the changes).
In code: `users.messages_read_through`, `components/friends/Messages.tsx` (ADR-036).

### Read together

A way to share a book: the friend also reads the owner's **materials** of that book, which are the highlights, notes,
saved insights and flashcards. It is one-way. The friend's own materials stay private.

Not: share the book only (the friend gets the book, and none of the materials).
In code: `books.grant_mode = 'together'`, `/me/v2/books/{id}/shared-materials` (ADR-036).

### Sign in, sign out

The reader enters their account on a device, and leaves it. A reader **signs in** with an email and
a password, or with Google.

Not: log in, login, log out, logout.
In code: `/auth/login`, `/auth/logout`.

### Create an account, close an account

A guest **creates an account** to keep what they have. A reader **closes an account** to delete it
and everything in it.

Not: register, sign up; delete account (as the name of the action; the app's button says it today).
In code: `/auth/register`, `DELETE /me/account`.

### Password reset

The reader forgot the password. TextStack sends a link by email, and the reader sets a new password.

Not: recovery, restore.
In code: `/auth/forgot-password`, `/auth/reset-password`.

### Download, offline

Two words for two things. To **download** is an action: the reader puts a book on the device.
**Offline** is what the reader can then do: read with no network. A downloaded book must be
readable offline.

Not: "offline book". Say "downloaded book".

## Words for the people who build it

These words are for docs, code comments and pull requests. Readers do not see them.

### Sync

The work that makes a reader's devices and the server hold the same library. Each device sends its
changes and gets the changes of the others.

Not: replication, mirroring.
In code: the `/me/v2` routes.

### Bundle

The web part of the Android app, as one signed zip. The APK has one bundle. A live update brings a newer
bundle with no store release, and it starts at the next start of the app.

Not: OTA, patch.
In code: `platform/android/liveUpdate.ts`, `/android-bundles/<native level>/`.

### Outbox

The list of changes that a device keeps until the server accepts them. Because of the outbox, a reader
can read and highlight with no network.

Not: queue, pending writes.
In code: the `outbox` table on the phone.

### Revision

A number on a highlight, a word, a reading position or a book. The server adds 1 to it when a device
edits, deletes or restores the row. A review of a word does not change it. A write names the revision it read. If the row changed since then, the write loses.

Not: version.
In code: `revision`, `expectedRevision`.

### Operation

One change that the server must apply only once, for example a review or a shared chapter. The device
gives each operation an id, so a repeated send does nothing new.

Not: request, command.
In code: `operation_id`.

### The web app, the Android shell

The web app is the one UI of TextStack (`apps/web`). It runs in the browser. The Android shell is the
Android app: a thin native frame that runs the `android` build of the web app (ADR-035). The shell has
no screens of its own. iOS has no app.

Not: the mobile app, the Expo app (deleted 2026-11-30), the native app.
In code: `apps/web`, `apps/android`, the platform seam `apps/web/src/platform/`.

### Scenario, step

A scenario is one journey of a reader, written as steps: Given, When, Then. Each scenario is a test
that runs on the Android app and on the web app. A reader-visible feature starts as a scenario.
[The scenarios](stories/scenarios.md) lists them.

Not: e2e case, test case, spec (as the name of the journey).
In code: `apps/web/e2e/specs/`.

### Device flow

A way to sign in on a device or an app that cannot show the sign-in page, for example the browser
extension. The extension shows a code, and the reader approves the code on textstack.app.

In code: `/auth/device/*`.

## Areas

Every change to TextStack belongs to one area. The same list is used for the changelog, the task
board and these docs.

For readers:

- **Library**: books and where they are.
- **Reading**: opening a book, the reading screen, the reading position, offline.
- **Highlights**: highlights and the notes on them.
- **Vocabulary**: words, explanations, translations, reviews.
- **Assistant**: sharing chapters, insights, keys.
- **Account**: guests, accounts, signing in, closing an account.

For the people who build it:

- **Data**: the databases and moving data between them.
- **Ops**: running TextStack, releases, checks.
- **Docs**: these pages.

How many changes an area gets does not decide if it is an area. And an area is not a separate
service: it is a part of the product with its own words.

Not an area: "mobile". The phone is a place where TextStack runs, not a part of it. A change to
highlights on the phone is a Highlights change.

In code: the folders are Library, Reading, Annotations, Vocabulary, Discussion, Identity. They
match the six reader areas one to one.

## Names that do not change

Database tables, saved history and the names of the assistant's tools keep their old names. The "In
code" lines map them to the words above.
