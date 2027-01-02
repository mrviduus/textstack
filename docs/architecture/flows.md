# How a book moves through TextStack

[index.md](index.md) lists the parts. This page shows how a request moves between them, one
picture per scene.

## The map

One API, one worker, one Postgres, three clients (the web app, the Android app in a Capacitor shell,
the browser extension) and an MCP bridge. There is no queue table and no broker: the worker only
cleans up. Everything runs on one home server behind a Cloudflare tunnel, and all ports bind to
`127.0.0.1` — nginx is the only way in.

```mermaid
flowchart LR
    subgraph internet["Public internet"]
        web["Web SPA<br/>React 19 · IndexedDB"]
        mob["Android shell<br/>Capacitor · book files on the device"]
        ext["Chrome extension<br/>clip · device flow"]
        mcpc["MCP clients<br/>claude.ai · ChatGPT"]
    end

    cf["Cloudflare<br/>DNS · TLS · tunnel"]

    subgraph home["Home server · ports on 127.0.0.1"]
        nginx["nginx :80 · only ingress<br/>SPA + reader frame"]
        api["api :8080<br/>ASP.NET Core · .NET 11<br/>REST · OAuth 2.1 · hosted jobs"]
        mcp["mcp-server :8090<br/>35 tools · HTTP bridge"]
        worker["worker<br/>retention · file sweeps"]
        db[("Postgres 16 · textstack_v2")]
        fs[("data/library · data/storage<br/>book files · covers<br/>+ tts/translate/explain caches")]
    end

    subgraph third["Third parties"]
        openai["OpenAI<br/>gpt-4.1"]
        tts["Edge TTS<br/>WebSocket"]
        mail["Resend · Google"]
    end

    web & mob & ext & mcpc -->|HTTPS| cf
    cf -->|tunnel| nginx
    nginx -->|"/api, /oauth"| api
    nginx -->|/mcp| mcp
    mcp -->|"HTTP, forwards bearer"| api
    api -->|Dapper| db
    worker -->|Dapper| db
    api & worker --> fs
    api -->|HTTPS| openai
    api -->|WSS| tts
    api -->|HTTPS| mail
```

Not drawn: admin shell (`textstack.dev`), migrator, Sentry, Aspire dashboard.

## 1. Upload a book

```mermaid
sequenceDiagram
    autonumber
    actor U as Reader
    participant c as Web / Android
    participant api
    participant fs as data/library
    participant db as Postgres

    U->>c: pick a file
    c->>api: PUT /api/me/v2/books/{id} (metadata, sha256)
    api->>db: insert book + book_files row
    c->>api: PUT …/files/{fileId}/parts/{n} (one per part)
    c->>api: POST …/files/{fileId}/content (complete)
    api->>api: check parts against the file, check quota (entitlements tier)
    api->>fs: attach the bytes
    c->>api: PUT …/files/{fileId}/toc (the reader's TOC)
    api->>db: book_files.toc
```

- The server parses nothing here (ADR-033; ADR-043 has the one exception, a chapter for the assistant): the reader opens the file itself and syncs its TOC, which
  `GET …/chapters` and the assistant read.
- Sync protocol (revisions, `operation_id`, parts): [v2-sync-protocol.md](../internal/v2-sync-protocol.md).

## 2. Read a book

Detailed behavior: [open a book and resume](../internal/v2/reader-open-resume.md).

```mermaid
sequenceDiagram
    autonumber
    actor U as Reader
    participant c as Web / Android
    participant api
    participant db as Postgres
    participant cache as disk cache
    participant ext as Edge TTS / OpenAI

    U->>c: open book
    alt Android, file on the phone
        c->>c: open the retained file, render in the reader page
    else web
        c->>api: GET /api/me/v2/books/{id}/files/{fileId}/content
    end
    c->>api: PUT /api/me/v2/books/{id}/reading-state
    api->>db: write reading_state (revision)
    U->>c: listen / translate / explain
    c->>api: /api/tts, /api/translate, /api/explain
    api->>cache: SHA256 key hit?
    alt miss
        api->>ext: generate
        api->>cache: store
    end
    api-->>c: audio / text
```

- The Android app reads offline: the file and the local library live on the device; sync runs beside it.
- The reader is our foliate-js fork in a sandboxed page ([ADR-029](adr/ADR-029-foliate-for-v2-epub.md), [ADR-032](adr/ADR-032-one-engine-foliate-fork.md)).
- Every paid or slow call (TTS, translate, explain) is behind a disk cache, so a repeat costs nothing.

## 3. Claude via MCP

```mermaid
sequenceDiagram
    autonumber
    participant cl as claude.ai
    participant mcp as mcp-server
    participant api
    participant db as Postgres
    actor U as Reader

    cl->>mcp: POST /mcp (no token)
    mcp-->>cl: 401 + WWW-Authenticate (resource metadata)
    cl->>api: OAuth 2.1: register, /oauth/authorize (PKCE)
    api->>U: consent page /en/oauth/consent
    U-->>api: approve
    cl->>api: POST /oauth/token
    api-->>cl: tso_ access + tsr_ refresh (stored hashed)
    cl->>mcp: tool call save_my_highlight + Bearer tso_
    mcp->>api: PUT /api/me/v2/annotations/{id} with the same bearer
    api->>db: resolve token by hash, write highlight
    api-->>mcp: 200
    mcp-->>cl: tool result
```

- The bridge holds no state and no secrets. It only forwards the bearer; the API checks it.
- Tokens are stored as hashes, so a DB leak does not leak working tokens.
- Assistant writes have a per-user rate limit.

## 4. Background work

Hosted services in api and worker: retention cleanup, the library's file sweeps, the TTS cache sweep.
See [index.md](index.md#where-the-data-lives).

## 5. Save a word and review it

```mermaid
sequenceDiagram
    autonumber
    actor U as Reader
    participant c as Web / Android
    participant api
    participant db as Postgres

    U->>c: save a word on the reading screen
    c->>api: PUT /api/me/v2/vocabulary/words
    api->>db: vocabulary_words (+ the sentence in its examples)
    U->>c: open Practice
    c->>api: GET /api/me/v2/vocabulary/due
    U->>c: Forgot / Almost / Knew
    c->>api: POST /api/me/v2/vocabulary/reviews
    api->>api: SrsEngine.Calculate: the next stage and the next date
    api->>db: the word's new schedule and the answer's id (its last 20)
```

The server keeps the schedule. Only "Knew" counts as a correct answer. Each word is at one of five
stages, and each stage waits longer before the word comes back:

1. **New**: comes back at once. One correct answer moves it on.
2. **Recognition**: 1 day.
3. **Recall**: 3 days.
4. **Context**: 7 days.
5. **Mastered**: 14 days, then twice as long after each correct answer, up to 60 days.

From Recognition to Context, a word needs two correct answers in a row to move on. A wrong answer
moves the word one stage back, and it comes back in 1 day. A Mastered word goes back to Recall. A
wrong answer at New or Recognition keeps the stage, and the word comes back in 12 hours. After three
correct answers in a row at Mastered, the word leaves the review queue.

The rules are in `backend/src/Vocabulary/TextStack.Vocabulary/SrsEngine.cs`. The sync rules for
words: [v2-sync-protocol.md](../internal/v2-sync-protocol.md) "Payloads → Vocabulary".

## Trust boundaries

| Who | How they prove identity | Where it is checked |
|-----|-------------------------|---------------------|
| Web and Android users | JWT access (60 min) + rotating refresh. Google, email or guest | Endpoints call `GetUserId` |
| Claude, ChatGPT | OAuth 2.1 + PKCE, hashed `tso_`/`tsr_` tokens, scope `library` | API (`McpKeyAuth`); the bridge only forwards |
| Extension, stdio MCP | Device-flow JWT or `tsk_` connect key | API (`McpKeyAuth`) |
| Admin | Separate `admin_access_token` cookie | `AdminAuthMiddleware` on `/admin/*` |
