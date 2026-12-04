# Architecture

<img src="../assets/pixel-icons/architecture.svg" width="48" height="48" alt="">

New here? Read [a book's journey](story.md) first. It tells the same thing as a short story with
pictures. This page gives the technical names.

## TextStack in one paragraph

TextStack is one server program (the API), one background program (the worker) and one PostgreSQL
database. Three apps talk to the API: the web app, the Android app and a browser extension. The
Android app is the same web app inside a thin native frame (Capacitor). An AI assistant comes in
through the MCP server, a small bridge to the API. The book files stay on disk, beside the database.
The apps open the books. The server never reads the text of a book
([ADR-033](adr/ADR-033-client-is-the-only-parser.md)).

The backend is one program, split into projects with strict rules about who may use whom. Tests
check the rules ([ADR-006](adr/006-modular-monolith.md), [ADR-034](adr/ADR-034-architecture-tests.md)).

What is in progress now: [STATUS.md](../STATUS.md).

## Read in this order

1. This page: the parts and what each one does.
2. [flows.md](flows.md): how a request moves between the parts, one picture per scene.
3. [data-model.md](data-model.md) and [data-access.md](data-access.md): the tables, and the rules
   to read and write them.
4. [frontend.md](frontend.md): the apps and the shared packages.
5. [Decisions](adr/README.md): why each large choice was made.

## How a request gets in

```
Internet ─► Cloudflare (DNS + TLS) ─► Cloudflare Tunnel ─► nginx on the home server
   textstack.app ─┬─ the web app + the reading screen's frame
                  ├─ /api/*  → api
                  └─ /mcp    → mcp-server
   textstack.dev  ── admin app
```

Everything runs on one home server. All programs listen only on `127.0.0.1`, so nginx is the only
way in. Each program is a Docker service in `docker-compose.yml`:

- **db**: PostgreSQL 16, the database `textstack_v2`.
- **migrator**: runs once at start. It applies the SQL files in `database/`
  ([ADR-026](adr/ADR-026-sql-first-migrations.md)). The API waits for it.
- **api**: the HTTP API. It also clears the old read-aloud audio.
- **worker**: removes expired data and stray file parts. Only one worker runs
  ([ADR-023](adr/ADR-023-single-instance-no-fire-and-forget.md)).
- **mcp-server**: the bridge for AI assistants. It keeps no data.
- **admin**: the admin app on `textstack.dev`, a login and an empty home page.
- **aspire-dashboard**: shows traces on a developer's machine. Production does not run it.

## Backend projects

All projects are in `backend/src/` and in `textstack.sln`. The arrows show who may use whom:

```
Api ──► Application ──► Domain ◄── Infrastructure
 │           │             ▲
 │           └─► Ai.*, Vocabulary
 └─► Tts                   │
                        Worker
```

- **Domain**: the records of the product (book, highlight, word). It uses no framework.
- **Contracts**: the shapes of requests and responses, and the list of assistant tools.
- **Application**: what the product does. It names the repositories it needs but does not
  write SQL.
- **Infrastructure**: the SQL (Dapper, [ADR-028](adr/ADR-028-dapper-and-repositories.md)), the
  book files on disk, email.
- **Api** and **Worker**: the two programs. They put the other projects together.
- **Tts**: reads text aloud with Edge TTS.
- **Vocabulary**: the review schedule of saved words ([flows.md](flows.md#5-save-a-word-and-review-it)).
- **Ai.\***: the calls to OpenAI, the evals, and the MCP server. The MCP server uses only
  `Contracts` and talks to the API over HTTP.

## The request pipeline

Each request goes through these steps in `Api/Program.cs`. The order matters:

`ForwardedHeaders` → `Cors` → `AppVersion` → `ExceptionMiddleware` → `UserStoragePolicy` →
`StaticFiles(/storage)` → `/health`, `/health/ready` → `Routing` → `WriteFreeze` →
`McpKeyAuth` → `RateLimiter` → `AccountGuard` → `GuestActivity` → `AdminAuth` → `PathGates` →
endpoints.

Two rules come from this order:

- The rate limiter comes after routing. Before routing, it cannot see which limit an endpoint has.
- `PathGates` closes by path: `/me/*` needs a signed-in reader, and `/internal/*` answers only
  inside the Docker network ([ADR-024](adr/ADR-024-auth-fails-closed-by-path.md)).

There is no ASP.NET authentication middleware. Each endpoint reads the token itself (`GetUserId`).

## Where the data lives

- **The database**: books, reading positions, highlights, words, accounts. 13 app tables in 6 schemas
  ([how the database works](database.md), with pictures; [the data model](data-model.md), the exact reference).
- **`./data/library`**: the book files. They are outside the public folder, so no URL serves them
  directly.
- **`./data/storage`**: avatars and book covers, served at `/storage`
  ([ADR-001](adr/001-storage-bind-mounts.md)).
- **Disk caches** (`./data/tts-cache`, `explain-cache`, `translate-cache`): a second request for
  the same audio or the same explanation costs nothing.
- **On the reader's device**: the web app keeps highlights, translations and audio in the browser
  (IndexedDB). The Android app also keeps the book files and a local library, so it reads with no
  network.

The worker runs no queue, and there is no message broker. It wakes on a timer and removes old data.

## Outside services

TextStack still works when one of them is down. Only that one feature stops.

- **OpenAI** (`gpt-4.1-mini`): translate and explain. If it is down, reading still works.
- **Edge TTS**: reads text aloud. It needs no key.
- **Resend**: sends password reset and admin emails.
- **Google and Apple**: sign-in. Email and password, and guests, still work without them.
- **Sentry**: collects errors from all programs and apps. Without a key it does nothing.
- **Cloudflare**: DNS, TLS and the tunnel to the home server. If it is down, the site is down.
- **GitHub Actions**: checks each pull request, and deploys each merge to `main`.
- **Google Play**: gets each Android release. Installed apps keep working without it.

## See also

- [flows.md](flows.md): upload, read, the assistant, words.
- [frontend.md](frontend.md): the apps and the packages.
- [auth.md](auth.md): sign-in, guests and accounts.
- [Decisions](adr/README.md): the ADRs that are in force, and the history.
