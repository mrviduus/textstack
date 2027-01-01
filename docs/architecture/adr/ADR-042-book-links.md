# ADR-042 — A link that opens the book

**Status:** Accepted (owner, 2027-01-01) · **Date:** 2027-01-01 · **Builds on:** [ADR-036](ADR-036-friends-and-book-grants.md) (friends and book grants) · **Changes:** ADR-036 "Options rejected", "Share links for anybody"

## Context

A reader sends a book to a person they know, in a chat. The link of "Send to" (now "Share") opened the card of the book: a title and an
author, with no cover and no text. The chat showed the picture of TextStack. The other person could not read the book.

ADR-036 rejected links for anybody, because a link can be passed on. The owner decided that the person who sends the
link gives the permission with it. The other person must not need an account, a request or an answer.

## Decision

1. **Who opens the link can use the book.** They see the title, the author, the cover and the description. They can read
   the book, add it to their library, and download the file. They need no sign-in. To read, a visitor with no session gets a guest session.
2. **The address is `/b?k=<key>&v=<version>`.** The key holds the id of the owner, the id of the book and a signature (HMAC-SHA256,
   16 bytes, with a key made from the JWT secret). The ids alone open nothing. There is no table and no end date.
   The version opens nothing, and a link without it works. It changes with the title, the author, the description, the cover
   or the name of the sender. A chat keeps a preview by its address, so a new version makes the chat read the preview again.
3. **Only the owner's own book has such a link.** A guest, a book from a friend and a book with no file on the server keep
   the link of the book's card. An assistant cannot get a link.
4. **The chat gets a preview of the book**, made by the API (`GET /shared-book/page`). The robot of a chat runs no
   script. The preview has nothing of TextStack in it. Telegram shows the name of the sender over the title (`og:site_name`). A person goes on to `/en/shared/#<key>` by a script.
   A meta refresh does not work here: the robot of Telegram follows it and shows the preview of the app.
5. **"Read" makes a copy.** The page sends the file to the visitor's own library, as an upload. So the book works as each
   other book there: the reading screen, Kindle (with an account) and sync. The two people do not become friends. The visitor sees only the name and the photo of the sender (6). The sender sees nothing of the visitor.
6. **The link shows who sent it: the name and the photo of the account** (owner, 2027-01-01; the first version showed
   neither). A book from a known person has a face, and there is no switch. The privacy policy says it. An account with
   no name shows neither; the email address never shows. The answers are `noindex` and `no-store`. The key is in the query or after
   `#`, and the access log of nginx keeps neither.

## Consequences

- **A link can be passed on.** TextStack cannot see or stop that. The terms say that the sender must have the right to share the book.
- **The link stops when the owner deletes the book**, or the account. There is no other way to stop it. A copy that a
  visitor made stays with them.
- A change of the JWT secret stops every link.
- The signature protects the link, not the ids in it: a person who decodes the key sees the account id of the owner. A public profile shows the same id.
- To stop one link and keep the book, the key needs a stored part. Add it when a reader asks for it.

## Options rejected

- **Sign-in before reading.** One step more for the person who got the book. The owner decided against it. A sign-in for the
  functions that cost money is a different decision.
- **A link for one person, with an end date.** It needs a table and screens to manage the links.
- **A grant to the visitor.** A grant needs a friendship and an account, and it gives no download.
