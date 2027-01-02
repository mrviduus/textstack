# The stories of TextStack

**Agreed with the owner on 2026-11-12 (#1251).** A change to a story is a change to the product: it needs the owner.

TextStack is a library you carry with you. These thirteen stories say how people use it. Every
sentence has the same shape: **someone does something with something**. There is no code here and
no technical name. The technical pages come after the stories, not before.

Why stories come first: the words in them become the only words the project uses. The same word in
the app, in the code, in the changelog and in these docs.

## How to read a story

- **Who** is in the story is in bold the first time.
- A *thing* people work with is in italics the first time. These things become the glossary.
- Each step has a mark that says where it comes from:
  - **(owner)** the owner decided it. The source is named under the story.
  - **(today)** the app does this today. It was read in the code or the existing docs.
  - **(to check)** nobody has decided it, or two sources disagree.
- "After the move" means after the move to V2, the new library and reader. The move finished on
  2026-11-17, so those steps are how the app works now.

## The people

- **Reader**: reads books. May have an account, or use the app as a guest.
- **Assistant**: the reader's own AI helper, outside TextStack.
- **TextStack**: the app itself. It keeps books and remembers things for the reader. The reader's
  own books are their *library*.
- **Helper**: an outside service the library asks to explain or translate a word.
- **Contributor** and **Maintainer**: people who change TextStack.

---

## Story 1. A reader brings a book and starts reading

The tests of this story: [the scenarios](scenarios.md#story-1).

1. The **Reader** picks a *book file* on their device. (today)
2. **TextStack** checks if the reader already has this exact file. If yes, it opens the book they
   have. It makes no second copy, and it never replaces a book. (owner, 2026-11-30)
3. TextStack adds the *book* to the reader's *library*. (today)
4. The Reader opens the book. (today)
5. The *reading screen* shows the first page. (today)
6. TextStack remembers the *reading position* as the reader moves. (today)
7. The site gets a new version while a tab is open. The next screen opens in the new version, with no error
   screen. (owner, 2026-12-23)

**After the move:** the book opens straight from the file on the device. The reader does not wait
for TextStack to prepare it, and does not need an account or a network. (owner)

**Today:** the reader's device opens the book file itself. TextStack does not cut the book into
chapters and keeps no text of it. To add a book, the device needs a network: the file goes to
TextStack, so that the reader's other devices get it. A reader with no account gets a guest
session at that moment (Story 6). To read a book that is on the device, the reader needs no
network (Story 7). (today)

**Word:** the reader *adds* a book. The app still says "upload". The app text has not changed
yet.

Sources: `v2-target-model.md` (stories, identity decisions of 2026-10-28), `flows.md` "Upload a book".

---

## Story 2. A reader comes back on another device

The tests of this story: [the scenarios](scenarios.md#story-2).

1. The **Reader** signs in on a second device. (today)
2. **TextStack** shows the reader's *library* there. (today)
3. TextStack brings the *reading position*, the *highlights* and the *words* to the new device.
   This happens by default after sign-in. (owner)
4. TextStack brings the *book file* only if the reader turned that on. If not, the book is shown
   as "not on this device", and the reader adds the file again. (owner)
5. The Reader opens the book and continues from the saved position. (today)
6. If the reader moved in the book on both devices, TextStack does not jump by itself. It says
   there is a newer position and lets the reader choose. (today)
7. The *progress*, the furthest point read, never moves back because the reader went back a few
   pages. (owner)

**To check:** what the reader sees when two devices disagree is decided for the new reader, but the
exact words on screen are not written yet.

Sources: `v2-target-model.md` "Optional cloud sync" (owner, 2026-10-28), `reader-open-resume.md`.

---

## Story 3. A reader meets a hard word

The tests of this story: [the scenarios](scenarios.md#story-3).

1. The **Reader** taps a *word* on the reading screen. (today)
2. **TextStack** asks a **Helper** for a short *explanation* that fits this book. (today)
3. The reading screen shows the explanation. If the Helper is away, reading still works. (today)
   A translation is an option: the Reader turns it on in the reading settings, or asks for it on the
   card. (owner)
4. The Reader may listen to how the word sounds. (today)
5. The Reader saves the word. (today)
6. TextStack puts the word into the reader's *vocabulary*, with the sentence and the book it came
   from. (today)
7. The next time the word appears, in any book, the reading screen shows a small translation next to
   it. The reader does not have to stop. (owner)
8. Later the Reader does a *review* of their words, from all books or from one book. (today)
9. Saving a word again never resets what the reader already learned. (owner)

**Words:** the list is the *vocabulary*, one item is a *word*, the practice is a *review*.

Sources: `v2-target-model.md` story 1 and the vocabulary row (owner), [flows.md](../architecture/flows.md#5-save-a-word-and-review-it).

---

## Story 4. A reader marks a passage

The tests of this story: [the scenarios](scenarios.md#story-4).

1. The **Reader** selects a passage on the reading screen. (today)
2. The Reader marks it as a *highlight* and picks a colour. (today)
3. The Reader may write a *note* on the highlight. A note always belongs to a highlight. (owner)
4. **TextStack** keeps the highlight with the book, together with the words that were marked. (today)
5. The Reader sees all highlights of a book, and of all books, in one place. (today)
6. If the reader replaces the book file with a new edition, TextStack keeps every highlight and
   its words. It does not move a highlight to a place it is not sure about. (owner)

**Words:** *highlight* and *note*. The new database calls them "annotations"; that stays a
technical name.

A *bookmark* is not a highlight and not the reading position. It is its own feature on the
reading screen. (owner)

Sources: `v2-target-model.md` highlights row and replacement decisions (owner, 2026-10-28 and 29).

---

## Story 5. A reader talks about a chapter with their assistant

The tests of this story: [the scenarios](scenarios.md#story-5).

1. The **Reader** gives their **Assistant** a *key* to their library, once. (today)
2. The Reader finishes a chapter and shares that *chapter* with the Assistant. Sharing is always a
   clear action by the reader. Sharing one chapter does not share any other. (owner)
3. The Assistant reads the shared chapter and what the reader worked out before. (owner)
4. The Reader and the Assistant talk. The conversation lives with the Assistant, not in TextStack. (owner)
5. When they reach a conclusion, a changed view or an open question, the Assistant saves it into
   the book as a *checkpoint*. (owner)
6. **TextStack** confirms that it was saved. If it was not, the Assistant says so. (owner)
7. When the Reader returns, the Assistant gets those saved thoughts first, and keeps them apart
   from today's talk. It does not rewrite what the reader thought before. (owner)
8. The Assistant never marks a chapter as read, and never adds or deletes words, just because they
   talked. (owner)
9. The Reader opens the page of the book and sees the checkpoints there, newest first: the date and
   the topic of each. A checkpoint opens to show what the reader thought, what the Assistant
   suggested, the conclusions and the open questions. (owner, #1405)

**Words:** there are two things here, and they keep two names. (owner)

- A *checkpoint* is a saved stage of the conversation. New ones are added; earlier ones stay. Steps
  5 to 7 are about checkpoints.
- An *insight* is a conclusion or a summary of a book or a chapter. It can be edited.

"Review" is kept for practising words.

**Honest limit, to keep in the story:** deleting something in TextStack does not delete the copy the
Assistant already has.

Sources: `mcp-discussion-checkpoints.md` "Domain story" (owner, 2026-10-29), `v2-target-model.md`
story 2 and 3, the assistant-handoff log (git history).

---

## Story 6. A guest gets an account, and later closes it

The tests of this story: [the scenarios](scenarios.md#story-6).

1. A **Reader** uses TextStack with no *account*. They are a *guest*. TextStack keeps a guest's
   books, reading positions, words and highlights as it keeps an account's, with lower limits. (today)
2. The guest creates an account. (today)
3. **TextStack** moves everything the guest had into the account: books, reading positions,
   words and highlights. Nothing is lost and nothing is asked twice. (owner)
4. From now on TextStack copies reading positions, words and notes between the reader's devices. (owner)
5. The Reader signs out. TextStack removes the account's data from this device and keeps the
   books that were added as a guest. If something is not saved to the account yet, it warns first. (owner)
6. The Reader closes the account. TextStack deletes the account and everything in it at once. It
   cannot be undone. (today)

**Words:** *account* and *guest*. Both are already used the same way everywhere.

Sources: `v2-sync-protocol.md` "Guest → account merge" and "Sign-out, account deletion" (owner
decisions 2 and 3), ADR-014, the delete-account page of the app.

---

## Story 7. A reader reads with no network

The tests of this story: [the scenarios](scenarios.md#story-7).

1. The **Reader** keeps a book on their device. (today)
2. The network goes away. (today)
3. The Reader opens the book. The reading screen shows it from the device. It waits for no network
   and for no sign-in. (owner)
4. The Reader reads and makes highlights. The device keeps them. The words that the reader saved
   before stay marked in the text. To save a new word, the reader needs the network. (owner, 2026-11-28)
5. The network comes back. **TextStack** sends what the device kept to the reader's account. (today)
6. A book that is not on the device cannot be opened with no network. TextStack says so in plain
   words. (today)

**Words:** the reader *downloads* a book to keep it on the device, and reads *offline* when there
is no network. Two words for two things. (owner)

Sources: the reading-path rule in `CLAUDE.md`, `apps/android/CLAUDE.md`.

---

## Story 8. A contributor changes TextStack

The tests of this story: [the scenarios](scenarios.md#story-8).

1. A **Contributor** picks an *issue*: a short note that says what should change. (today)
2. The Contributor makes the change on their own copy. (today)
3. The Contributor runs the *checks*. (today)
4. The Contributor offers the change as a *pull request* and says which *area* it touches. (today)
5. A **Maintainer** reads it and accepts it. (today)
6. The change goes live by itself. (today)
7. The change appears on the *changelog* page, under its area. (today)

The areas are one list now. It is in the [glossary](../glossary.md).

Sources: `start/first-pr.md`, `.github/release.yml`.

---

## Story 9. A reader finds a book to read next

The tests of this story: [the scenarios](scenarios.md#story-9).

1. The **Reader** looks for a book that is not in the library. They search *Open Library*, a free
   catalog of books outside TextStack. (owner, 2026-12-02)
2. The Reader opens the *book card*: the cover, the author, the year and what the book is about.
   (owner, 2026-12-02)
3. The Reader taps "Want to read". The book goes to the *"Want to read"* tab of the library. It is
   not in the library yet: TextStack keeps only its name, not a file. (owner, 2026-12-02)
4. The Reader removes the book from "Want to read" when they no longer want it. (owner, 2026-12-02)
5. A guest can do all of this too. When the guest creates an account, the list goes with them.
   (owner, 2026-12-02)

Sources: the catalog and friends plan (#1752).

## Story 10. A reader connects Telegram

The tests of this story: [the scenarios](scenarios.md#story-10).

1. The **Reader** with an account connects *Telegram* on the Profile tab. They tap "Connect
   Telegram", open the TextStack bot and press Start. (owner, 2026-12-02)
2. Later, friend requests come to that Telegram chat. (owner, 2026-12-02)
3. The Reader disconnects Telegram on the Profile tab when they no longer want the messages.
4. A guest cannot connect Telegram: friends and messages need an account. (owner, 2026-12-02)

Sources: the catalog and friends plan (#1754).

## Story 11. Readers find each other through a book

The tests of this story: [the scenarios](scenarios.md#story-11).

1. The **Reader** with an account turns on "Show me on book cards" on the Profile tab. It is off
   until the Reader turns it on. (owner, 2026-12-02)
2. Another Reader finds the same book in Open Library. The *book card* shows, under "Who reads
   this book", the readers of that book who turned it on. A friend shows there, and in the search, only with the
   switch on too (owner, 2026-12-30). Friends come first. When nobody shows
   the book yet, the card says so and shows the switch "Show me on book cards". (owner, 2026-12-03)
3. The other Reader taps "Add friend" next to the name. The button then says "Request sent".
   TextStack sends the request to the Reader's Telegram and shows it in the app. A count on the
   Profile tab says that a request waits. (owner, 2026-12-03) The count comes with no tap, while the
   app is open and when it comes back to the screen. A request that comes while the app is open also shows a
   notice with "Open". (owner, 2026-12-03, #1796) On Android, a request also comes as a push, when the app is
   closed too: "Alice wants to read Dune together". A tap opens the profile. The app asks to allow notifications at
   the first friend action, or when a Reader shown on book cards opens the profile; never again after a no. (owner, 2026-12-04, #1796)
4. The Reader taps "Accept" under "Friends" on the Profile tab, and the two become *friends*. Or
   the Reader taps "Decline". (owner, 2026-12-03)
5. The book card shows a friend as "Friend". Friends see each other's progress only in a book that one of
   them lets the other read. (owner, 2026-12-30) The request says what "Accept" does, before the Reader taps
   it: the two become friends, and a request that names a book also shares that book. (owner, 2026-12-30)
6. The Reader taps "Remove" next to a friend on the Profile tab, and confirms. The two are friends no more, and the
   books that they let each other read go from both libraries. (owner, 2026-12-30)
7. A guest cannot do this: friends need an account. The book card tells a guest to create an
   account to see who reads the book. (owner, 2026-12-03)

Sources: the catalog and friends plan (#1758).

---

## Story 12. A reader lets a friend read a book

The tests of this story: [the scenarios](scenarios.md#story-12).

1. The **Reader** with an account opens the menu of a *book* in the *library* and taps "Who can
   read". The Reader checks a *friend*. Only the owner of the book does this, and only for a
   friend. (owner, 2026-12-03)
2. The friend's library shows the book, "From" and the Reader's name. The friend reads the
   Reader's *book file*: TextStack makes no copy, and the file counts only for the Reader.
   (owner, 2026-12-03) The book page of the friend offers no "Download the file". (owner, 2026-12-30)
3. The friend opens the book. The top line of the *reading screen* shows where the Reader is:
   the name and the *progress* in percent. (owner, 2026-12-03)
4. A book has 50 friends who read it, at most. The friend cannot give the book to somebody else.
   (owner, 2026-12-03)
5. The Reader unchecks the friend. After the next sync, the book goes from the friend's library.
   It goes too when the Reader removes the book or closes the account. (owner, 2026-12-03)
   When the Reader checks the friend again, the book comes back with the friend's own place, highlights and notes.
   (owner, 2026-12-30)
6. The Reader answers for the books they let friends read. A DMCA notice takes the access away.
   (owner, 2026-12-03)
7. A checked friend gets the book only. The Reader can choose "Read together" for this friend, and then also shares the
   *materials* of the book: the highlights, notes and flashcards. The friend sees them on
   the page of the book, in a tab with the Reader's name, and cannot change them. The friend's own notes stay private.
   The Reader can choose "Book only" again, and the tab goes. (owner, 2026-12-30)
8. On the *reading screen*, the friend can turn on the highlights and notes of the Reader in the reading settings. They
   are off at first. A highlight of the Reader has a frame, and a tap on it shows the note. (owner, 2026-12-31)

Sources: the catalog and friends plan, W4 (#1763).

---

## Story 14. A friend asks to read a book

The tests of this story: [the scenarios](scenarios.md#story-14).

1. The **Reader** with an account opens the card of a *book*. A *friend* who has the book shows under "Who reads
   this book", with "Ask to read". A friend whose book the Reader can read already shows no button.
   (owner, 2026-12-04)
2. The Reader taps "Ask to read". The friend gets the request on the profile and in Telegram, as a friend request.
   (owner, 2026-12-04)
3. The friend accepts. The Reader's library shows the book, "From" and the friend's name, as in story 12. The
   profile of the friend says that the Reader can read the book now. (owner, 2026-12-04)
4. Every accepted request that names a book shares that book, also a first friend request. (owner, 2026-12-04)

Sources: #1798, #1801.

---

## Story 13. The Android app gets a new version with no store update

The tests of this story: [the scenarios](scenarios.md#story-13).

1. A **Maintainer** changes the web part of TextStack. **TextStack** makes a new *bundle* of the Android app
   from it. (owner, 2026-12-03)
2. The Android app gets the bundle in the background, on any network. TextStack signs each bundle, and the app
   refuses a bundle with no signature or a bad one. (owner, 2026-12-03)
3. The new bundle starts at the next start of the app, never while the **Reader** reads. (owner, 2026-12-03)
4. The Reader reads the books on the device as before, with no network. (owner, 2026-12-03)
5. A bundle that does not start goes away by itself: the app goes back to the bundle of the store version, and
   never takes that bundle again. (owner, 2026-12-03)
6. The Profile tab says which bundle runs, and when it was built. (owner, 2026-12-03)

Sources: the live updates plan (#1762).

---

## Story 15. A reader reports a problem

The tests of this story: [the scenarios](scenarios.md#story-15).

1. The **Reader** with an account opens "Send feedback" from the Profile tab (on a wide website: from the account menu), writes what is on their mind and sends it. The ⋯ menu of the reading screen (on a phone: the side menu) has the same form: "Report a problem". (#1859, #2101, #2103)
   (owner, 2026-12-05, #1790) They can first choose "Report a bug" or "Share an idea". The title of the issue then
   starts with that word. The form keeps the text and the choice when it closes. (owner, 2026-12-23)
2. TextStack makes a GitHub issue from it, with the label `feedback`. The issue has the text, the app and its
   version, and "from an account". It has no email, no name and no account id: issues are public. (owner, 2026-12-05)
3. The Reader can also tell an assistant connected through MCP to send the feedback. The issue is the same.
   (owner, 2026-12-05)
   In the feedback sheet, "Write with your assistant" opens the connected Claude or ChatGPT with the draft. The
   assistant asks short questions, shows the final text and sends it when the Reader agrees. With no assistant
   connected, it opens ChatGPT, as the book's Discuss does. (owner, 2026-12-06, #1824)
4. When GitHub does not answer, the app says so and keeps the text. The Reader sends it again. (owner, 2026-12-05)
5. A guest cannot send feedback. One account sends at most 10 a day. (owner, 2026-12-05)

Sources: #1790, #1824.

---

## Story 16. A reader makes flashcards about a book

The tests of this story: [the scenarios](scenarios.md#story-16).

1. The **Reader** opens the Review tab of an own book and adds a *flashcard*: a question and an answer. They can choose
   the chapter it is about. (owner, 2026-12-24, ADR-040)
2. The Reader edits or deletes a flashcard in the same place. An edit keeps the review schedule.
3. The Reader reviews the flashcards of the book. A card shows the question, then the answer, and comes back later on
   the schedule of the words.
4. When the Reader deletes the book, its flashcards go too. The warning says so. The saved words stay.
   (owner, 2026-12-24)
5. The Reader asks their *assistant* for flashcards. The assistant shows them, and saves the ones the Reader agrees to.
   The Review tab shows them "From the assistant". The assistant also edits and deletes flashcards when the Reader asks.
   (owner, 2026-12-24, #2121)
6. TextStack makes no flashcards by itself.

**Words:** a *flashcard* is a question about a book. A saved word is not a flashcard: it is in the *vocabulary*.

Sources: [ADR-040](../architecture/adr/ADR-040-question-cards.md), #2118, #2121.

---

## Story 17. A reader shows books on a public profile

The tests of this story: [the scenarios](scenarios.md#story-17).

1. The **Reader** with an account opens the menu of an own book and chooses "Public profile". The app shows what others
   will see: the name, the photo, and the title, author and cover of the book. (owner, 2026-12-30, ADR-041)
2. The Reader publishes the book. Anyone with the link of the *public profile* sees it, with no account too. Nobody can
   open the book there. Search engines do not list the page. (owner, 2026-12-30)
3. Another reader with an account selects "Connect". This is a friend request that shares no book. (owner, 2026-12-30)
4. The Reader takes a book back. It leaves the page. With no published book, the link shows nothing.
5. A book from a friend cannot be public.

Sources: [ADR-041](../architecture/adr/ADR-041-public-profiles.md), #2164.

---

## Story 18. A reader invites a friend

The tests of this story: [the scenarios](scenarios.md#story-18).

1. The **Reader** with an account taps "Invite a friend" on the profile, or in "Who can read" with no friends yet. The app
   makes the *invite link* and shows ways to send it. (owner, 2026-12-31, ADR-036)
2. The friend opens the link. The page shows the name and the photo of the Reader, and no books. It needs no account.
3. The friend taps "Create an account to connect". After the sign-up, the friend request goes by itself. A friend with an
   account taps "Connect". The request shares no book. (owner, 2026-12-31)
4. The Reader accepts the request, and the two are friends. The link alone makes nobody a friend. (owner, 2026-12-31)
5. The Reader can turn the link off. It then stops for everybody who has it.

Sources: [ADR-036](../architecture/adr/ADR-036-friends-and-book-grants.md), section 6.

---

## Story 19. TextStack writes to the reader

The tests of this story: [the scenarios](scenarios.md#story-19).

1. A new **Reader** makes an account. The Profile shows a number: one new *message*. (owner, 2026-12-31)
2. The Reader opens the profile. The welcome of the founder opens. The founder's name and photo are on it.
   With a public profile, the founder also offers a look at their books. (owner, 2026-12-31)
3. The Reader can tap "Add … as a friend". The two are then friends at once. No book is shared. Nothing happens with no
   tap. (owner, 2026-12-31)
4. The Reader closes the message. It stays on the profile, and it is not new on any device.
5. Nobody can answer a message, and readers do not write to each other. (owner, 2026-12-31)

An account from before the messages gets no welcome.

Sources: [ADR-036](../architecture/adr/ADR-036-friends-and-book-grants.md), section 7.

---

## Story 20. A reader blocks or reports another reader

The tests of this story: [the scenarios](scenarios.md#story-20).

1. The **Reader** sees another reader: a friend, a friend request, a book card, a public profile, or the notes of a friend.
   Next to the name is the button "Block or report". (owner, 2027-01-01)
2. The Reader taps "Block". The sheet says what it does before the tap. The friendship and the shared books end, and the two
   do not find each other any more. The other reader gets no message.
3. The Reader sends a report with a reason and, if they want, some words. It goes to the founder by email. When it does not
   go, the app says so and keeps the words.
4. The Reader ends the block on the profile, under "Blocked readers". Nothing comes back by itself.

Sources: [ADR-036](../architecture/adr/ADR-036-friends-and-book-grants.md), section 8.

---

## Story 21. A reader sends a book in a chat

The tests of this story: [the scenarios](scenarios.md#story-21).

1. The **Reader** chooses "Share" in the menu of an own book, or on its page, and sends the link. (owner, 2027-01-01)
2. The chat shows who sent the book, the cover, the title, the author and the description of the book, and nothing of TextStack. (owner, 2027-01-01)
3. The other person opens the *book link*, and sees the name and the photo of the Reader. They need no account. They read the book, add it to their library, or download
   the file. (owner, 2027-01-01)
4. The link works until the Reader deletes the book.

Sources: [ADR-042](../architecture/adr/ADR-042-book-links.md).

---

## The words and the areas

The stories gave the project its words. They live in one place: the [glossary](../glossary.md).
One word per thing, the words not to use, and the list of areas.

## What is still open

The words are decided (owner, 2026-11-12). Two things are left:

1. Is each story right? Change any sentence. The steps marked (owner) quote earlier decisions; say
   if one has changed.
2. Story 2: the exact words on screen when two devices disagree.

Not a story, on purpose: a public catalogue of TextStack's own. It went away with the move. Story 9
searches Open Library instead.
