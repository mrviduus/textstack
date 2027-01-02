# Backend guide

Claude loads this guide when it works under `backend/`. The guide was rewritten for one database at M6 (2026-11-17). For layers, middleware order and patterns, read the root `CLAUDE.md`.

## Key files

| Area | Path |
|------|------|
| Domain | `backend/src/Domain/` (`Library`, `Reading`, `Annotations`, `Vocabulary`, `Discussion`, `Identity`, `LLM`) |
| Application (services, repository ports) | `backend/src/Application/` (`Library`, `Reading`, `Annotations`, `Vocabulary`, `Discussion`, `Identity`, `Sync`) |
| Data source + repositories (Dapper) | `backend/src/Infrastructure/Persistence/AppDataSource.cs`, `Persistence/Repositories/` |
| Schema ledger | `database/migrations/`, `database/migrate.sh`, `database/run.sh`, `database/README.md`; image `backend/Docker/Migrator.Dockerfile` |
| API entry, middleware | `backend/src/Api/Program.cs`, `backend/src/Api/Middleware/` |
| Sync API (`/me/v2`) | `backend/src/Api/Endpoints/SyncEndpoints.cs`, gate `backend/src/Api/Sync/SyncGate.cs` |
| Catalog search + book card (`/me/v2`), the search module | `backend/src/Search/TextStack.Search/` (domain, ports, Open Library adapter), `backend/src/Api/Endpoints/SearchEndpoints.cs` |
| "Want to read" (`/me/v2`) | `backend/src/Api/Endpoints/CatalogEndpoints.cs` |
| Telegram (link an account's chat; a new account → the owner's chat, `TELEGRAM_ADMIN_CHAT_ID`) | `backend/src/Api/Endpoints/TelegramEndpoints.cs`, `backend/src/Application/Telegram/TelegramLinks.cs`, `backend/src/Api/Services/TelegramBot.cs` (sends) |
| Friends (readers on the book card, requests, "Who can read") | `backend/src/Api/Endpoints/FriendsEndpoints.cs`, `backend/src/Application/Friends/`, `backend/src/Infrastructure/Persistence/Repositories/FriendRepository.cs`, `BookGrantRepository.cs` |
| Old paths on V2 (clip, highlights/all, explain, translate) | `backend/src/Api/Endpoints/CompatEndpoints.cs` |
| Route snapshot | `tests/TextStack.UnitTests/Routes/routes.public.txt` |
| Worker | `backend/src/Worker/Services/` (`RetentionCleanupWorker.cs`, `HeartbeatWorker.cs`, `DescriptionFillWorker.cs`: Open Library descriptions, #1877) |
| Storage | `backend/src/Infrastructure/Services/LocalFileStorageService.cs` (`/storage`), `LibraryFileStore.cs` (`/library`) |
| Vocabulary SRS | `backend/src/Vocabulary/TextStack.Vocabulary/` (`SrsEngine.cs`) |
| TTS | `backend/src/Tts/TextStack.Tts/`, `backend/src/Api/Endpoints/TtsEndpoints.cs` |
| Profile, account | `backend/src/Api/Endpoints/ProfileEndpoints.cs`, `AccountEndpoints.cs` |
| Email | `backend/src/Infrastructure/Services/ResendEmailService.cs` |
| AI account policy | `backend/src/Api/Extensions/AiAccountPolicy.cs` |
| Feedback → GitHub issue | `backend/src/Api/Endpoints/FeedbackEndpoints.cs`, `backend/src/Api/Services/GitHubIssues.cs` |
| MCP | `backend/src/Ai/TextStack.Ai.Mcp/`, manifest `backend/src/Contracts/Mcp/McpManifest.cs` |

## API endpoints

The source of truth is `backend/src/Api/Endpoints/` (`Map*Endpoints()` in `Program.cs`). For every ungated route, `tests/TextStack.UnitTests/Routes/routes.public.txt` is also a source of truth.

**Public**: `POST /explain`, `POST /translate` (nginx maps `/api/translate` onto it), `GET /tts?text=&lang=&voice=&speed=` (`/tts/timestamps`), `GET /mcp/manifest`, `GET /health`, `GET /health/ready`, `GET /profiles/{userId}` and `GET /profiles/{userId}/books/{bookId}/cover` (the public profile, ADR-041; `PublicProfileEndpoints.cs`), `GET /invite?code=` (who an invite link is from, ADR-036; `InviteEndpoints.cs`), `GET /shared-book?k=`, `/shared-book/{cover,file,page}?k=` (a book link, ADR-042; `BookLinkEndpoints.cs`; nginx maps `/b` onto `page`), `POST /telegram/webhook` (only with the `X-Telegram-Bot-Api-Secret-Token` of `setWebhook`; `allowed_updates` message and callback_query: Start, and the friend request buttons)

**Auth**: `POST /auth/login`, `/auth/guest`, `/auth/google`, `/auth/refresh`, `/auth/refresh-mobile`, `/auth/logout`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/test-login` (only with `ENABLE_TEST_AUTH`), `GET /auth/me`; device flow `POST /auth/device/{code,token,approve,deny}`

**OAuth** (ADR-017): `GET /.well-known/oauth-authorization-server`, `GET /oauth/authorize`, `GET /oauth/requests/{req}` (a signed request), `POST /oauth/authorize/{approve,deny}`, `POST /oauth/{token,register,revoke}`, `GET /oauth/token-status`; `GET/DELETE /me/oauth/grants`

**Account**: `GET/PUT /me/profile`, `POST/DELETE /me/profile/avatar`, `DELETE /me/account`, `GET/POST/DELETE /me/mcp/keys`, Telegram (#1754): `GET/DELETE /me/telegram`, `POST /me/telegram/link`, Kindle address (#2018, account only): `GET/PUT/DELETE /me/kindle`

**Sync API** `/me/v2` (`SyncGate` filter). Every route, payload and code is in `docs/internal/v2-sync-protocol.md` "Endpoints".
- status: `GET /status`
- library: `GET /library/changes`, `GET /books/by-sha256/{sha256}`, `PUT/PATCH/DELETE /books/{id}`
- bytes: `PUT|GET /books/{id}/files/{fileId}/parts[/{index}]` (GET lists the stored parts: resume), `POST|GET /books/{id}/files/{fileId}/content`, `PUT|GET /books/{id}/cover`
- TOC (ADR-033 P3): `PUT /books/{id}/files/{fileId}/toc`; chapters: `GET /books/{id}/files/{fileId}/chapters` (the synced `toc`; empty until a reading screen writes it; no chapter text, ADR-033)
- chapter text for the assistant (ADR-043): `GET /books/{id}/chapters/{chapterKey}/text?ahead=` (read from the EPUB now, kept nowhere; 409 `chapter_ahead`, 422 `chapter_unreadable`)
- reading: `GET /reading/changes`, `GET/PUT /books/{id}/reading-state`, `POST /books/{id}/reading-state/reset`, `PUT /reading/sessions/{clientSessionId}`, `GET /stats?period=&tz=` (#1366)
- annotations (highlights, notes, bookmarks): `GET /annotations/changes`, `PUT/DELETE /annotations/{id}`
- vocabulary: `GET /vocabulary/changes`, `GET /vocabulary/due`, `PUT /vocabulary/words`, `GET/PATCH/DELETE /vocabulary/words/{id}`, `POST /vocabulary/words/{id}/restore`, `POST /vocabulary/reviews`
- question cards (ADR-040, "Flashcards"): `GET /books/{id}/cards`, `POST /books/{id}/cards` (the assistant, up to 100), `PUT /books/{id}/cards/{cardId}`, `DELETE /cards/{id}`, `POST /cards/{id}/reviews`
- discussion: `POST/GET /books/{id}/shares`, `GET/DELETE /shares/{id}`, `POST/GET /books/{id}/checkpoints`, `DELETE /checkpoints/{id}`, `GET/POST /books/{id}/insights`, `POST /books/{id}/notes` (the reader's note, #1959), `DELETE /insights/{id}`
- send to Kindle (`KindleEndpoints.cs`, #2018; account only, rate limit `send-to-kindle`, 20 per day per user): `POST /books/{id}/send-to-kindle` mails the current file (EPUB or PDF, 28 MB at most) to the saved Kindle address; with no `ResendApiKey` it sends nothing and answers 204
- feedback (`FeedbackEndpoints.cs`, #1790; account only, rate limit `feedback`, 10 per day per user): `POST /feedback` makes a GitHub issue in a private repository (`GitHubIssues`); the MCP tool `send_feedback` calls it too
- catalog (`SearchEndpoints.cs`, the search module, #1752 #1874): `GET /catalog/search?q=`, `GET /catalog/works/{workKey}` (Open Library, through the API); suggestions while typing (#1876): `GET /catalog/suggest/readers?q=` (rate limit `suggest`, 120/min; word by word (#1925): each word of the query starts a word of the title, in any order; a discoverable stranger's title also starts with the first word, of 3 letters or more; top 5; never a title the caller has; empty for a guest), `GET /catalog/suggest/catalog?q=` (rate limit `catalog`; Open Library top 5, from 3 letters); "Want to read" (`CatalogEndpoints.cs`): `GET /wishlist`, `PUT/DELETE /wishlist/{id}`
- friends (`FriendsEndpoints.cs`, #1758; account only, a guest gets 403 `account_required`, an assistant credential 403 `insufficient_scope`): `GET /friends`, `PUT /friends/discoverable`, `DELETE /friends/{friendUserId}` (ends the friendship and the grants between the two, both ways), `PUT/DELETE /friends/{userId}/block` and `POST /reports` (ADR-036 section 8; a report is an email to `FOUNDER_EMAIL`, rate limit `reports`, 10 per day per user, 503 `report_unavailable` when it does not go), `GET /catalog/works/{workKey}/readers?title=` and `GET /catalog/readers?title=` (#1876, a card by title, no work key) (friends first; `fraction` only for a book the two share; a friend shows only when discoverable, in the search and the counts too), `POST /catalog/readers/counts` (#1771; at most 50 works, one SQL round trip), `PUT /friend-requests/{id}` (rate limit `friend-requests`, 10 per day per user; the receiver's Telegram chat and Android phones get the request, `PushSender`, FCM), `POST /friend-requests/{id}/decide`, `PUT /push-token` (#1796; body `token` + `refreshToken`: the phone's FCM token on its own sign-in, `sessions.push_token`); "Who can read" (#1763): `GET /books/{id}/grants`, `PUT/DELETE /books/{id}/grants/{friendUserId}` (rate limit `book-grants`, 100 per day per user; at most 50 friends per book, 409 `grant_limit`), `GET /books/{id}/companions`, `GET /books/{id}/shared-materials` (the owner's materials, only for a grant in the mode `together`, which the `PUT` sets). A grant gives the friend a books row on the owner's bytes; the feed's book carries `sharedBy`
- publication (`FriendsEndpoints.cs`, ADR-041; the same rules as friends): `PUT/DELETE /books/{id}/publication` shows an own book on the public profile, or takes it back
- book link (`FriendsEndpoints.cs`, ADR-042; the same rules): `GET /books/{id}/link` gives the key of the link that opens an own book for anyone

**Old paths answered from V2** (`CompatEndpoints.cs`). Clients still call them: `POST /me/books/clip` (browser extension), `GET /me/highlights/all`

**Admin**: `POST /admin/auth/{login,logout,refresh}`, `GET /admin/auth/me`, `GET /admin/stats` (the owner's totals for marketing, `AdminStatsRepository`).

**Internal**: no routes are mapped. `PathGates` returns 403 for `/internal/*` off the docker network.
