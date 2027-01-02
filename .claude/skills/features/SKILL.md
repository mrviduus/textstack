---
name: features
description: How TextStack's product features work end to end — books and upload flow, chapters (the synced TOC), reading sessions, translate/explain/TTS, vocabulary SRS, guest sessions and merge, email/password auth, highlights, catalog search and "Want to read", friends, Telegram, book grants and companions, Android live updates. Use when you change or debug one of these features, or before you add a new one beside them.
---

# Key concepts and features

This skill was rewritten for one database at M6 (2026-11-17). These parts are gone: the old public catalog (works, editions, authors, genres; the Open Library search in "Catalog, friends and grants" is new), SEO, SSG, auto publish, reading goals/achievements, the tutor and the legacy reading screen. Some can come back on V2: #1366.

## Key Concepts

**A book is the reader's own.** `books` → `book_files` (one row per file version, any of epub, pdf, mobi, azw3, fb2, cbz) → reading state, highlights, vocabulary, shares, checkpoints, insights. Schema: [ADR-031](../../../docs/architecture/adr/ADR-031-v2-schema.md), `database/migrations/`. Sync contract: [`v2-sync-protocol.md`](../../../docs/internal/v2-sync-protocol.md) (a revision per row, an `operation_id` per logical write, change feeds by cursor).

**Upload flow**:
1. The client hashes the file (sha256) and calls `GET /me/v2/books/by-sha256/{sha256}`. The same bytes are the same book.
2. The client calls `PUT /me/v2/books/{id}` (the import: the metadata and the file version, with its TOC if the client read one). Then it sends the parts (`PUT …/files/{fileId}/parts/{index}`).
3. The client calls `POST …/files/{fileId}/content`. The server checks the quota inside the attach (`LibraryContentService.cs`).

The client code is `packages/shared/src/api/upload.ts`.

The bytes land under `data/library` (`LibraryFileStore.cs`). The browser extension clips a page through `POST /me/books/clip`.

**Chapters = the TOC from the reading screen** (ADR-033). The reading screen parses the file and syncs its TOC (`PUT …/files/{fileId}/toc`, `book_files.toc`). `GET …/chapters` serves the TOC. The TOC is empty until a client sends it: at the import, or when a reader opens the book. The server parses a book in one case only: one chapter of an EPUB for the assistant (`GET /me/v2/books/{id}/chapters/{chapterKey}/text`, `EpubText`, ADR-043). It follows the chapter rule of `packages/reader/src/chapters.mjs`, so change the two together.

**`chapter_number` is an ordering key, not a display ordinal.** Some books start at 0, some at 1 or 2. Show a chapter's **title** and use the number only to sort.

**Reading sessions**: `PUT /me/v2/reading/sessions/{clientSessionId}`, idempotent by the client's id. The reading stats read them back as daily totals (`GET /me/v2/stats`, #1366). The time-left estimate does not read them: it uses a default pace (`apps/web/src/hooks/useReadingPace.ts`).

**Translation**: `POST /translate` (and `/api/translate`) through OpenAI. Config: `OpenAI:ApiKey`, `OpenAI:Model`, `OpenAI:Translate:MaxTextLength`.

**Explain (contextual)**: `POST /explain` gives an LLM explanation of 2–3 sentences for a word or a phrase in its sentence, or for a passage of 101–500 characters (`ExplainPrompt.For`, `OpenAI:Explain:Model`).
- The cache is a SHA256-keyed file cache at `data/explain-cache`.
- The route is rate limited per IP.
- Impl: `backend/src/Api/Endpoints/ExplainEndpoints.cs`, mapped by `CompatEndpoints.cs`.
- The reading screen has one card for a word, a selection and a highlight (`apps/web/src/reader/popups/ReaderCard.tsx`). It translates at once and streams Explain inside it. In **definition mode** (native = book language), a tapped word is explained at once. A word or a phrase goes to the vocabulary only on Save.

**TTS**: Edge TTS through a direct WebSocket. `backend/src/Tts/TextStack.Tts/` (`EdgeTtsClient`, `EdgeTtsService`: a disk cache, swept at start and on a timer).
- Routes: `GET /tts?text=&lang=&voice=&speed=` → `audio/mpeg`, `GET /tts/timestamps`. No auth.
- Cache `data/tts-cache/` (env `Tts__CachePath`); config `Tts:MaxTextLength`, `Tts:TimeoutSeconds`.
- Without a writable cache, TTS still works. Web hook: `useTts()`.

**Vocabulary SRS**: words saved on the reading screen sync through `/me/v2/vocabulary/*`. The server saves by key, merges case variants on `word_key`, and adds examples idempotently. To retire a word is not to delete it.
- The server schedules (`SrsEngine.cs` in `backend/src/Vocabulary/TextStack.Vocabulary/`, called by `VocabularySyncService`).
- `POST /me/v2/vocabulary/reviews` applies an answer to the locked card. No table keeps the answers (`0025`): the card keeps the operation ids of its last 20 (`last_review_operation_ids`, the newest first) and the hash and stage before of the newest. A retry of any of them is a replay (200), so a lost response cannot move the card twice. `GET /me/v2/vocabulary/due` is the queue.
- Examples are a jsonb array on the card (`vocabulary_words.examples`, `0026`), oldest first. An operation id is unique per card, checked under the card's lock. No FK checks an example's book and file: `MissingBookOrFileAsync` checks them before the write.
- Clients: `apps/web/src/pages/VocabularyPage.tsx`, `VocabularyReviewPage.tsx`, `components/vocabulary/`. The Android app shows the same pages; its data calls are in `apps/web/src/platform/android/vocabulary.ts`.
- `ReviewCardDto.reviewMode` is vestigial (see `packages/shared/src/types/api.ts`).

**Guests**: a guest reads on a **real server-side user row**, which the server makes on demand ([ADR-014](../../../docs/architecture/adr/ADR-014-guest-sessions.md)).
- `POST /auth/guest` makes a user with `is_guest`, a synthesized email and a normal token pair. Every `/me/*` write works for it.
- **Each client has its own triggers.** Web: an upload (the landing `AddBook.tsx`, the library upload controls through `useUploadSession.ts`) and saving a word on the reading screen (`useReaderVocabulary.ts`). Opening the reading screen is **not** a trigger: a crawler that runs JS made 7,147 of 7,263 guest rows that way until 2026-09-28.
- The Android shell runs the same web triggers. Its `createGuestSession` (`apps/web/src/platform/android/account.ts`) mints no guest when that would wipe a real account's books that only this device holds (#1611).
- Registering **promotes the same row in place**. Signing in to an existing account **merges** the guest per aggregate (`IAccountMergeRepository`, `AuthService`). OAuth grants and MCP keys die with the guest.
- Auth responses carry `guestMergeSkipped`; the web shows it (`GuestMergeSkippedToast` in `App.tsx`).
- Clients send `Authorization` on the merge entry points (`/auth/register`, `/auth/login`, `/auth/google`). They **refresh an expiring token first** (`packages/shared/src/api/tokenExpiry.ts`). An expired bearer merges nothing and still answers 200.
- `capabilitiesFor(user)` (`packages/shared/src/lib/capabilities.ts`) is the single source of guest policy. `isAuthenticated` stays `user !== null`; never inline `user?.isGuest`.
- Entitlements: `Entitlements:Tiers:Guest` = `{ StorageLimitBytes: 50MB, MaxBooks: 1, DailyEnrichmentCap: 50, AiEnabled: false }` (`backend/src/Api/appsettings.json`, `EntitlementOptions.cs`). Unset or `<=0` means unlimited/allowed.
- Rate limiting: `guest-session` per IP per 5 min, `RateLimits:GuestSessionPermitLimit` (prod 3; CI raises it).
- `GuestActivityMiddleware` keeps `LastActiveAt` (10 min debounce in memory).
- `RetentionCleanupWorker` (`backend/src/Worker/Services/`) deletes idle guests once a day. An empty guest goes after 30 days. A guest with data goes after 90 days, counted from 2026-11-24.

**Sign-in**: a reader signs in with email and password or with Google, on the web and in the Android app. The web uses Google's web sign-in (`apps/web/src/lib/googleSignIn.ts`); Android uses the native one (`apps/web/src/platform/android/google.ts`).
- `ResendEmailService` sends password resets. The page is `apps/web/src/pages/ResetPasswordPage.tsx`, on the web and in the Android app.

**Highlights**: highlights live on `/me/v2/annotations` (colours, notes). Bookmarks are annotations of colour `bookmark` (ADR-031 Amended 2026-11-15). The Highlights page reads `GET /me/highlights/all`. In the Android app, the page reads this device's highlights when it is offline or has no session (`apps/web/src/platform/android/vocabulary.ts`).

## Catalog, friends and grants (stories 9–12)

The catalog and friends plan (#1752) added these features in four waves. Reader help: `docs/help/find-a-book.md`, `docs/help/friends.md`. The decision: [ADR-036](../../../docs/architecture/adr/ADR-036-friends-and-book-grants.md). Every route is under `/me/v2`; `backend/CLAUDE.md` has the full list.

**Catalog search and "Want to read"** (story 9, #1752, #1770, #1771). A guest can do this too.
- The API asks Open Library: `GET /catalog/search?q=`, `GET /catalog/works/{workKey}` (`CatalogEndpoints.cs`, `OpenLibraryCatalog.cs`: a 5 s timeout, a 1 h cache, 502 `catalog_unavailable`). Rate limit `catalog`: 30 per minute per user. The browser loads the covers straight from `covers.openlibrary.org`.
- "Want to read": `GET /wishlist`, `PUT/DELETE /wishlist/{id}` (`WishlistService.cs`). The list is the jsonb array `users.wishlist` (`0023_wishlist_in_users`): `{id, workKey, title, author, coverId, createdAt}`, one per work. An id is unique per reader only. An add locks the user row. A remove takes the element out. The guest → account merge appends the guest's elements that the account does not have.
- One search field (#1770): the library field shows the reader's own books first, then "Search Open Library for …". While the reader types (#1876, `search/useSuggest.ts`, 250 ms pause): "Books of other readers" (discoverable readers only: friends by any words; strangers only by the start of the title, from 3 letters; `IReaderBookIndex` → `ReaderBookIndex`) and "In Open Library" (top 5, from 3 letters); the two groups come apart. A readers' book with no Open Library work opens `/catalog/books?title=` (`TitleCard`). Logic: `apps/web/src/search/useLibraryFind.ts`. Components: `apps/web/src/search/library/` (`LibrarySearch`, `LibrarySearchResults`, `bookChip`). The search starts a guest session first if there is none.
- Screens: routes `/catalog` and `/catalog/works/:workKey` (`pages/CatalogSearchPage.tsx`, `pages/CatalogWorkPage.tsx`, both thin). The parts are in the search module, `apps/web/src/search/catalog/` (#1874): `CatalogSearch`, `CatalogWorkCard`, `BookReaders`, `BackLink`, `NeedsSession`, `CatalogBookLink`, `CatalogCover`, `useWantToRead`. Helpers `workPath`, `toggleWanted`, `ownedCopy`: `apps/web/src/search/works.ts`. The tab: `components/library/WantToReadList.tsx`. Styles: `styles/catalog.css`, `styles/library-search.css`. Client: `packages/shared/src/search/catalog.ts` (`searchApi`: search, card, cover) and `packages/shared/src/api/catalog.ts` (`catalogApi`: Want to read). Backend: the `TextStack.Search` library (`backend/src/Search/`; Open Library behind `ICatalogSource`), endpoints `Api/Endpoints/SearchEndpoints.cs`.
- The card's main button is "Open" if the library has a book with the same title and author (`ownedCopy`), else "Want to read". "Have the file? Upload it" shows for a wanted book and opens the upload dialog.
- Tests: `specs/library/want-to-read.spec.ts` (the scenario answers the catalog routes itself; it never calls Open Library), `OpenLibraryCatalogTests`, `WishlistRepositoryTests`, `CatalogSearchPage.test.tsx`, `LibraryPage.search.test.tsx`.

**Telegram** (story 10, #1754). Account only.
- `GET/DELETE /me/telegram`, `POST /me/telegram/link` (`TelegramEndpoints.cs`, `TelegramLinks.cs`). The bot posts to `POST /telegram/webhook` (secret header of `setWebhook`). Columns `users.telegram_*` (`0019_telegram_in_users`): a hashed one-time code for 10 minutes, then the chat id. One chat belongs to one account (a unique index); a new code replaces the old one. Config `TELEGRAM_BOT_TOKEN`.
- Screen: `components/profile/TelegramRow.tsx`. Tests: `specs/account/connect-telegram.spec.ts`, `TelegramLinksTests`, `TelegramLinkRepositoryTests`.

**Friends** (story 11, #1758, #1771). Account only: a guest gets 403 `account_required`, an assistant credential 403 `insufficient_scope` (`RejectOAuthTokens`); the client asks `capabilitiesFor(user).canUseFriends`.
- The invite link (story 18, `0046`, ADR-036 section 6): `PUT/DELETE /friends/invite`, public `GET /invite?code=`; a request with `inviteCode` reaches a hidden reader. Screens: `InviteFriend`, `pages/InvitePage`, `Connect` (also on the public profile).
- Messages (story 19, `0047`, ADR-036 section 7): the texts are in the app, with a rising id (`LAST_MESSAGE`); `users.messages_read_through` is the last one opened (null: an account from before them). `GET /friends` gives `messages`, `PUT /messages/read` marks. The founder is the account of `FOUNDER_EMAIL` (empty: no messages); a request to it with no book is accepted at once in `FriendService.RequestAsync`. Screen: `Messages`; the badge: `useWaiting` in `TabBar.tsx`, also on `UserMenu`.
- Block and report (story 20, `0048`, ADR-036 section 8): `PUT/DELETE /friends/{userId}/block`, `POST /reports` (an email to `FOUNDER_EMAIL`, no table). The rule of a block is `FriendRepository.BlockedSql`: every query that shows a reader to another reader uses it. Screen: `ReaderSafety`, next to each reader.
- Book link (story 21, ADR-042, no table): `GET /me/v2/books/{id}/link` gives a signed key (`BookLinkService`). `/b?k=` is the chat preview (`BookLinkEndpoints.Page`), then `/en/shared/#<key>` (`pages/SharedBookPage`): Read and Add upload a copy to the visitor's library, Download needs no session.
- `GET /friends`, `PUT /friends/discoverable`, `DELETE /friends/{friendUserId}` (remove a friend: the pair's requests and the grants both ways go), `GET /catalog/works/{workKey}/readers?title=&author=`, `POST /catalog/readers/counts` (at most 50 works, one SQL round trip), `PUT /friend-requests/{id}` (10 per day per user), `POST /friend-requests/{id}/decide` (`friends` or `cancel`; accepting a request for a book also grants that book, #1798; between friends a request that names a book is "Ask to read", #1801, and the Telegram button does the same through `FriendService.DecideAndShareAsync`). Code: `FriendsEndpoints.cs`, `Application/Friends/FriendService.cs`, `FriendRepository.cs`.
- Tables (`0016_friends`, `0020_derived_friends_and_grants`): `users.discoverable` (default false), `friend_requests`. Two accounts are friends while the pair has an accepted request (one per pair, `ix_friend_requests_pair_accepted`). The readers query matches the trimmed title, and the author when both have one, with no case. A friend shows only when discoverable, as any reader (search, counts and "Ask to read" too). The `fraction` comes only for a book the two share (a live grant either way).
- Telegram: a new request goes at once, best effort, to the receiver's chat. The buttons say "Accept" and "Decline", as the app, and the message says what an accept shares (`TelegramBot.cs`; the app: `profile.friends.accept*`). The in-app list is the record.
- Screens: "Who reads this book" is `search/catalog/BookReaders.tsx`. The profile parts are in `components/friends/` (`FriendsSection`, `DiscoverableSwitch`, `ReaderAvatar`); styles `styles/friends.css`. The badge with the count of waiting requests is in `components/TabBar.tsx`. Client: `packages/shared/src/api/friends.ts` (`NO_NAME`, "A reader", is the name of a reader with no name).
- Tests: `specs/account/read-together.spec.ts`, `FriendServiceTests`, `FriendRepositoryTests`, `FriendsEndpointTests` (HTTP), `CatalogWorkPage.test.tsx`, `FriendsSection.test.tsx`, `TabBar.test.tsx`.

**Grants and companions** (story 12, #1763). Only the owner grants, only to a friend.
- `GET /books/{id}/grants`, `PUT/DELETE /books/{id}/grants/{friendUserId}` (100 per day per user; 409 `grant_limit` at 50 friends; 404 `no_content` when the server has no bytes of the file), `GET /books/{id}/companions`. Code: `BookGrantService.cs`, `BookGrantRepository.cs`.
- No table of its own (`0020_derived_friends_and_grants`). A grant writes, in one transaction, a `books` row of the friend (`origin = {kind: grant, ownerUserId, ownerBookId}`) and a `book_files` row with the owner's `server_storage_key`. The grant is live while the friend's row has no `removed_at`. No bytes are copied, and the quota skips grant rows. A revoke sets `removed_at` on the friend's book and clears its keys; the next sync drops it, and Android deletes its file (`HostStorage.dropRevoked`; an open book: after its close). A second grant brings that row back (same file), and gives its reading state and annotations a new `updated_at`, so each device reads them again. A byte sweep must check every live row before it deletes a stored file.
- "Read together" (ADR-036 section 5): `books.grant_mode` on the friend's row, `book` (or NULL) or `together`. `PUT …/grants/{friendUserId}` takes an optional `mode`. `GET /books/{id}/shared-materials` gives that friend the owner's highlights, notes, insights and flashcards, read only; the check is `BookGrantRepository.Opened`. The friend's view is the tab "From {name}" of the book page (`components/library/FriendMaterials.tsx`). In the reading screen, a switch in the settings (off at first) frames the owner's highlights in the text and adds the notes to the Notes tab (`reader/hooks/useFriendNotes.ts`, `friendHighlights` in `packages/reader`). The owner sets the mode for each friend in "Who can read" (`WhoCanRead.tsx`).
- Screens: "Who can read" in the book menu (`components/library/WhoCanRead.tsx`, opened from `BookActionMenu.tsx`). The feed's book carries `sharedBy`; the library rows and the book page show "From {name}". The top line of the reading screen is `reader/Companions.tsx`: "{name} · {N}%", percent only, nothing offline or on an error. Client: `packages/shared/src/api/grants.ts`.
- Tests: `specs/library/share-with-friend.spec.ts` (Android and web), `specs/library/friend-reads-granted-book.spec.ts` (Android, also offline), `BookGrantServiceTests`, `BookGrantRepositoryTests`, `WhoCanRead.test.tsx`.

**Public profile** ([ADR-041](../../../docs/architecture/adr/ADR-041-public-profiles.md)). Story 17.
- `PUT/DELETE /me/v2/books/{id}/publication` (account only, no assistant) sets `books.published_at`. A granted or removed book: 404. A removal clears it. The feed's book carries `publishedAt`.
- No sign-in: `GET /profiles/{userId}`, `GET /profiles/{userId}/books/{bookId}/cover` (rate limit `public-profile`, 300/min per IP; `noindex`). Unknown reader and nothing published are the same 404. A new public field needs a change of the ADR.
- Screens: "Public profile" in the book menu (`components/library/PublishBook.tsx`: the preview, Publish, Take it back) and in the friends part of the profile; the page `/:lang/profiles/:userId` (`pages/PublicProfilePage.tsx`). Client: `packages/shared/src/api/profiles.ts`.
- "Connect" there is a friend request with no book. A published book lets it reach a reader who is not discoverable (`FriendRepository.Insert`), and it never shares a book (`FriendService.RequestAsync`).
- Code: `PublicProfileEndpoints.cs`, `ProfileService.cs`, `PublicationRepository.cs`. Tests: `specs/account/public-profile.spec.ts`, `PublicProfileEndpointTests` (HTTP), `PublicationRepositoryTests`, `PublishBook.test.tsx`, `PublicProfilePage.test.tsx`.

**Android live updates** (story 13, [ADR-037](../../../docs/architecture/adr/ADR-037-android-live-updates.md)). A change to these screens reaches the Android app as a signed bundle at the next start of the app, with no Play release. Only a change to native code needs a raise of `nativeLevel` and a Play release. Code: `apps/web/src/platform/android/liveUpdate.ts`; tests `specs/reading/live-update.spec.ts`, `live-update-rollback.spec.ts`.

**Removed, for the record**:
- dictionary (2026-10-03);
- EPUB export (2026-09-28; the app gives back the uploaded file);
- ask/RAG and reading screen chat (2026-09-10);
- the catalog, SEO backfill, auto publish, SSG and the tutor (M6, 2026-11-17).
