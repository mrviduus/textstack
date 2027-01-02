# V2 sync protocol

**Status: In force: the contract of `/me/v2`.** Written 2026-10-30 as slice M2.1 of [v2-plan.md](v2/v2-plan.md), issue #1019. Binds
M2.2–M2.7 and R6: they implement these decisions unless the owner overrules them; owner-only decisions
are under [Unresolved questions](#unresolved-questions). Docs only: by itself it makes no code, schema
or deploy change. The two schema deltas (S6) are decisions for V2 migration `0001`, not changes made
here.

**Bound by:** [ADR-031](../architecture/adr/ADR-031-v2-schema.md) (rules 3, 5, 6; locator schemes; decided item 4) ·
[ADR-030](../architecture/adr/ADR-030-two-databases-one-cutover.md) · [ADR-029](../architecture/adr/ADR-029-foliate-for-v2-epub.md) ·
[ADR-019](../architecture/adr/ADR-019-reader-position-rules.md) · [ADR-014](../architecture/adr/ADR-014-guest-sessions.md) ·
[data-access.md](../architecture/data-access.md) · plan §4.4 (lifecycle contracts), §5.4 (old clients), §6.1 (merge).
**Describes code as merged:** `IReadingStateRepository`/`ReadingStateRepository`,
`ILibraryRepository`/`LibraryRepository` (M1.2, #1015); the M1.3 annotation and vocabulary and M1.4
discussion repositories. Deltas to all three: [Changes required](#changes-required).

## Goal and decisions

A reader who never signs in reads with no server at all (Story A). A reader who signs in gets their
library metadata, reading state, highlights and words on every device (Story B), and can opt one book
into file sync. Sync is additive: nothing on the reading path waits for it, and a failed or paused
sync loses nothing local.

Decided here:

| # | Decision | Why, in one line |
|---|---|---|
| S1 | **Per-item writes from a client outbox**, no batch endpoint | every write is idempotent by id, revision guard or `operation_id` (reset and restore included, by `expectedRevision`); a batch adds a second error model |
| S2 | **Pull = per-aggregate change feed** keyed by `(updated_at, id)` with a 30 s overlap | 4 synced aggregates, small per-user data; no change-log table to keep consistent with 24 others |
| S3 | **The server computes SRS**; the client sends the answer, not the schedule | `SrsEngine` stays the one definition; no C#/TS twin to drift |
| S4 | **File bytes go up in parts** over the existing parts protocol; resumable: the server lists the stored parts | Cloudflare caps a request at ~100 MB; the parts on disk are the only state a resume needs |
| S5 | **409 bodies name why a write lost**: `stale_revision`, `reset`, `file_replaced`, `unknown_file`, `deleted`, `operation_conflict`, `duplicate_file`, `id_conflict`, `book_removed` | closes M1.2's QA gap: a stale device could not tell a move from a reset from a replacement |
| S6 | **Schema deltas go to V2 migration `0001`** (`reading_state.reset_revision`, `ON UPDATE CASCADE` on every composite `(user_id, …)` FK, and the items the owner decisions and M1.3/M1.4 added — full list under [Changes required](#changes-required)) | the server cannot tell a reset from a move without the first; the guest merge cannot move rows without the second ([merge](#guest--account-merge)) |
| S7 | **Shares, checkpoints, insights and reviews are not pulled**; they are online lists | they are written online (share, MCP) or are history the client does not show offline |
| S8 | **Tombstones are kept forever** | rows are tiny; purging forces a "cursor too old" protocol nobody needs yet |

## Principles

1. **Client-generated UUIDs** (v4) for every row the client creates offline: books, files,
   annotations, words, reading sessions. The server never renumbers. Exceptions, by design: a word
   whose key already exists keeps the server's id ([Vocabulary](#vocabulary)); operation-keyed rows
   (examples, reviews, shares, checkpoints) get a server id, because nothing references them before
   the server has seen them.
2. **`revision` per mutable row** (`reading_state`, `annotations`, `vocabulary_words`): a write names
   the revision it read; a stale write loses and is told the current row. Never last-writer-wins by
   clock.
3. **`operation_id` per replayable append** (examples, reviews, shares, checkpoints): replay returns
   the original; a different payload under the same id is a conflict.
4. **Last-writer-wins nowhere a client edits**: `books` metadata gains `revision` in migration `0001`
   and `PATCH /books/{bookId}` takes `expectedRevision` → `stale_revision` like every other edit (owner
   decision 5). Reading sessions are first-write-wins by `client_session_id` (append-only facts, not edits).
5. **Locators are opaque** beyond the ADR-031 envelope: the server checks `version`, `scheme`, `value`,
   the `quote` length and the per-column quote rule; it never parses a CFI.
6. **Idempotency first, for `operation_id` rows only.** An example, review, share or checkpoint
   answers "have I seen this operation?" before any other rule, so replaying an append that succeeded
   before a deletion still answers 200. Revisioned rows check the tombstone first: a create replayed
   onto an annotation deleted since gets `deleted` (M1.3: the create loses with the tombstone as
   `Current`). A reading-state replay after a replacement gets `file_replaced`.
7. **Reading needs no account.** Every endpoint here is `/me/v2/*` (guest sessions included, ADR-014);
   the reader never calls one on its path.

## Payloads

Wire names are camelCase JSON. "Server" = set by the server, ignored on write. Times are RFC 3339; the
server stores them as UTC.

### Library

**Book** (`books`)

| Field | Type | Req | Rule |
|---|---|---|---|
| `id` | uuid | yes | client v4; unique across all users (PK) |
| `title` | string | yes | non-blank; client falls back to the file name (`library.mjs`) |
| `author` | string | no | |
| `language` | string | no | BCP 47 primary tag as the book declares it |
| `description`, `genre` | string | no | |
| `publishedYear` | int | no | |
| `tags` | string[] | no | default `[]` |
| `checkpointSavingEnabled` | bool | server | set only through its own endpoint |
| `hasCover` | bool | server | `cover_key IS NOT NULL`; the **client** extracts the cover and uploads it separately (`PUT /books/{bookId}/cover`, M2.6); the server checks size and format only — no server-side EPUB parsing for a cover (owner decision 4) |
| `createdAt`, `updatedAt`, `removedAt` | time | server | `removedAt` is the soft-removal tombstone |
| `currentFile` | File \| null | server on read | null = "not imported here" (catalog book, D5) |
| `origin` | — | never | hidden provenance; server sets `{"kind":"upload"}` on client imports; never sent to clients |
| `sharedBy` | `{userId, name}` \| null | server | on every book of the feed (#1763): the owner of a book that a friend lets the reader read (a grant); null for the reader's own book. A granted book has no "Who can read" |
| `publishedAt` | time \| null | server | since when the book is on the reader's public profile ([ADR-041](../architecture/adr/ADR-041-public-profiles.md)); null = private. Set only through its own endpoint; it changes `updatedAt`, not `revision` |

**File version** (`book_files`)

| Field | Type | Req | Rule |
|---|---|---|---|
| `id` | uuid | yes | client v4 |
| `sha256` | string | yes | `^[0-9a-f]{64}$`; uppercase is **400**, not lowered: the client keys local files by it |
| `byteSize` | int64 | yes | > 0; with `sha256` it identifies the bytes (`library.mjs` dedupes on both) |
| `originalName` | string | yes | display name only, never a device path (#1069: today's R2 host passes a path as `name`) |
| `format` | string | yes | `epub` \| `pdf` \| `mobi` \| `azw3` \| `fb2` \| `cbz` from clients, lowercase (ADR-032, #1128); `html` is server-only (clips) |
| `pageCount` | int | no | PDF |
| `toc` | json array | no | request only (import, replace), never in a response (ADR-033 P3): the reader's TOC in reading order, `[{key, title, depth, fraction}]`, keys unique and opaque (1–200 chars), titles 1–500, depth 0–6, fraction 0–1 (order not checked), ≤ 256 KB. Also written by `PUT …/files/{fileId}/toc`; read back by `GET …/chapters` |
| `isCurrent` | bool | server | |
| `hasToc` | bool | server | `toc IS NOT NULL`: the reader's TOC is written; false → `PUT …/toc` (ADR-033 P3) |
| `hasContent` | bool | server | `server_storage_key IS NOT NULL`: bytes downloadable |
| `contentRemovedAt` | time | server | the reader stopped syncing this version: no client uploads its bytes on its own; a deliberate upload clears it (M2.6). No route sets it since #2095 |
| `chapterCount` | int | server | on the library feed only, absent when null: the entries of the reader's TOC (ADR-033). A TOC write that changes the current file's TOC bumps `books.updated_at` (not `revision`), so the book re-enters a cursor pull with its `hasToc` and `chapterCount` |
| `createdAt` | time | server | |

### Reading state

One per book (`reading_state`, PK `(user_id, book_id)`), always on one file version.

| Field | Type | Req | Rule |
|---|---|---|---|
| `expectedRevision` | int64 \| null | yes (may be null) | null = first write; else the revision last read |
| `fileId` | uuid | yes | first write: the book's **current** file; later: the stored `fileId` |
| `currentLocator` | locator | yes | `epub-cfi` **must** carry `quote` (1–64 code points); `pdf-page` `{"page":N}`; `page-name` `{"page":"<key>","index":N}` |
| `bookFraction` | number | yes | 0..1 |
| `frontierLocator` | locator | no | sent with `frontierFraction` or not at all |
| `frontierFraction` | number | no | ≥ `bookFraction`; otherwise the server uses the position as the offered frontier |
| `completedAt` | time | no | set once; cleared only by a reset |
| `clientRecordedAt` | time | yes | the client's clock, already clamped by the client to its now + 5 min (ADR-019 `MAX_CLIENT_SKEW_MS`); the server stores it as sent |
| `revision`, `updatedAt`, `resetRevision` | | server | see [The revision rule](#the-revision-rule) |

**Locator schemes on V2 writes:** `epub-cfi`, `pdf-page` and `page-name` (positions only) from the V2 reader; the legacy
reader's `textstack-position-v1` and `textstack-anchor-v1` from the transitional server-chapter
reader (M2.7a, owner decision 2026-11-02, #1112). Only `epub-cfi` carries `quote`.
`pdf-page` values: a position is `{"page":N}` (1-based int); an annotation is the legacy `PdfAnchor`
`{"page":N,"rects":[{"x":…,"y":…,"w":…,"h":…}],"exact":"…"}` (page-relative, unscaled numbers).

**Scheme fits the file** (#1122, #1128; `SyncValidation.FitsFile`, and `ReadingStateRepository`'s
write SQL): `pdf-page` only on a `pdf`; `epub-cfi` on every other format (`epub`, `html`, `mobi`,
`azw3`, `fb2`, `cbz`), never on a `pdf`; `page-name` only on a `cbz` or an `epub`; `textstack-*` on any (its guard
is the chapter check).

**Page positions: `page-name` (#1188, owner decision 2026-11-13; ADR-031 "Amended 2026-11-13").** An
image-only CBZ has no text at any CFI, so no `epub-cfi` position of it can carry the required `quote`.
A page-based position is its own scheme instead, never a quote-less `epub-cfi`:

```json
{"version":1,"scheme":"page-name","value":{"page":"Vol 1/p02.jpg","index":1}}
```

| Member | Rule |
|---|---|
| `page` | the page's stable key: a CBZ image's entry name in the archive (as the page reads it: its extension lower-cased, `comicName`); a pre-paginated EPUB page's spine item href (the manifest href resolved against the OPF, e.g. `OEBPS/p2.xhtml`: foliate's section id), #1196. Both come from the file's bytes alone. 1–512 UTF-16 units, not blank, no control character (Unicode Cc), no NUL or lone surrogate |
| `index` | its 0-based section, an Int32 ≥ 0: a hint (ADR-019's same-page test, the CFI the page keeps beside it). Restore goes by `page` only |

No other member and no `quote` (400). The fraction is the state's `bookFraction`. Reading-state
`currentLocator` / `frontierLocator` only: an annotation with it is 400 (a CBZ has no text to
highlight). It fits a `cbz` or an `epub` file (400 `invalid_payload` on any other, the first write's and a
lost write's alike). On an `epub` it is a pre-paginated EPUB's page ([#1196](https://github.com/mrviduus/textstack/issues/1196),
owner rule 2026-11-13: any `epub`). The server cannot tell a pre-paginated EPUB from a reflowable one
(it never parses the OPF), so it takes `page-name` on any `epub`; a reflowable EPUB's position always
has text and a quote, so its clients write `epub-cfi` and never `page-name`. An `epub-cfi` position
without a quote is still refused on every format, except a bare one (only `version`, `scheme`, `value`;
migration 0009): "Mark as read" writes it as the start of a book with no reading state and no synced TOC
(ADR-033 P4; a PDF gets `pdf-page` 1), and clients resume it by `bookFraction`.

Clients (`packages/shared` `positionWrite` / `statePosition`): the page saves a CBZ or pre-paginated
EPUB position as `{cfi, page, index, fraction, at}` (no `quote`); it is written as `page-name` `{page, index}`
(the CFI is not sent) only when the file is a `cbz` or an `epub`, the position has no quote and the key
passes the rules above (else nothing is written, as for any position the server would refuse), and read
back as `{cfi: epubcfi(/6/2·(index+1)), page, index, fraction}`, which the page restores by `page`. A
host's move to it (`goTo`) also lands by `page`, never by the index's CFI: two devices may list a CBZ's
entries in different orders. ADR-019's same-page test compares `page` when the local place has one too,
else the index. Both hosts sync it like any other position: no CBZ exception is left on Android or the web.

**Transitional locators (until R8).** The two `textstack-*` schemes, as `textPosition.ts` and
`textAnchor.ts` serialize them; members a value does not name pass, as on `epub-cfi` (the serialized
`TextPosition` carries its own `v`):

| Scheme | Use | `value` |
|---|---|---|
| `textstack-position-v1` | reading-state `currentLocator` / `frontierLocator` only | `chapterSlug` (the chapter key: 1–200, non-blank), `chapterFraction` (0..1), optional `anchor` `{prefix, exact, suffix, startOffset, endOffset}` (`exact` 1–64 code points, `prefix`/`suffix` ≤ 32, offsets integers ≥ 0 with `endOffset ≥ startOffset`), optional `charOffset` (integer ≥ 0). A scroll-only position has no `anchor` (ADR-031 decided item 5) |
| `textstack-anchor-v1` | annotation `locator` only | `chapterKey` (1–200, non-blank), `prefix`, `exact` (≤ 4000 code points, a sanity bound; `selectedText`'s 4000 UTF-16 units binds first), `suffix`, `startOffset`, `endOffset`, otherwise the same rules as the position's `anchor`; offsets are int32 |

The server counts quote and context in code points. The clients cut them in UTF-16 units (the unit
of the offsets) but never between the halves of a surrogate pair (`notInSurrogatePair`, used by
`buildTextPosition` and the engine's `quoteAt`): a lone surrogate has no UTF-8 form and is refused
like a NUL.

A scheme in the other use, or a value breaking a rule, is 400 `invalid_payload`. Each such write is
accepted only on a file version of the user's whose synced TOC (`book_files.toc`, ADR-033 P4) has an
entry with the `key` it names — otherwise 409 `chapter_not_found`; for a file whose TOC no reader has
synced yet, with the message "This book's chapters are not known yet: open the book once in the reader."
The reader itself never writes these schemes. On reading
state the check is part of the write statement (a TOC rewrite cannot slip between a check and the
write) and covers what the write stores: the position's chapter always, the frontier's only when that
frontier is stored (none stored yet, or the offered one is further) — a client echoing back a stored
frontier whose chapter was renamed is not refused. The file's own codes come first: a loss on a file
that is not the current one is `file_replaced` / `unknown_file`, as any write on it. Annotations check
only a locator the write sets: an edit or a replay keeping the stored one is not refused. A catalog book has no file, and a locator
needs a `fileId` (400 without one), so these schemes never reach a file-less book. **No server or
client converts a `textstack-*` locator to a CFI, and foliate is never given one**: it is stored and
returned as sent, and only the transitional reader resolves it, against `book_chapters`.

**Two readers on one book.** Schemes are never compared: the revision rule alone decides which write
wins, whichever scheme it carries. The frontier is kept by fraction (`ReadingState.Furthest`), so a
`textstack-*` position and an `epub-cfi` position of one book are ordered by `bookFraction` like any
two. A reader that cannot resolve the stored scheme resumes from `bookFraction` (ADR-031
"Consequences"), and its next write replaces the locator by the ordinary revisioned write. A merged
locator naming a chapter the account's file does not have yet resumes from `bookFraction`; the next
write naming it is refused until the file's chapters exist ([Guest → account merge](#guest--account-merge)
step 5). A `textstack-*` locator on a superseded file is refused by the file guard like any other. An
annotation is anchored in one scheme for life: the V2 reader lists a `textstack-anchor-v1`
annotation as a quotation (its `selectedText`), the rule ADR-031 applies to catalog highlights.

**Removal.** The `textstack-*` write path goes when the V2 reader is ready on every client **and**
the old-client support window (plan §5.4, amended 2026-11-14 in #1330: until the owner's devices run the new build) has
closed — that is R8 ([#1040](https://github.com/mrviduus/textstack/issues/1040)), which also drops
`book_chapters` (M6.4). After it these schemes are refused again and survive only in migrated rows.

The client may omit the frontier entirely: the server keeps the furthest of every accepted position.
From R2's local store (`store.mjs` position `{cfi, quote, index, fraction, at}`):
`currentLocator = {"version":1,"scheme":"epub-cfi","value":cfi,"quote":quote}`, `bookFraction =
fraction`, `clientRecordedAt = at`.

**Reading session** (`reading_sessions`, push only)

| Field | Type | Req | Rule |
|---|---|---|---|
| `clientSessionId` | uuid | yes | the idempotency key; replay returns the stored row, first write wins |
| `bookId` | uuid | no | |
| `startedAt`, `endedAt` | time | yes | `endedAt ≥ startedAt` |
| `durationSeconds`, `wordsRead` | int | yes | ≥ 0 |
| `startPercent`, `endPercent` | number | yes | fractions 0..1 (the column names are legacy) |

### Annotations

| Field | Type | Req | Rule |
|---|---|---|---|
| `id` | uuid | yes | client v4 (R6 replaces the page's `h<base36>` ids) |
| `expectedRevision` | int64 \| null | yes (may be null) | null = create |
| `bookId` | uuid | yes | |
| `fileId` | uuid | if `locator` | **any** version of this book, current or not: a highlight made offline in a superseded version is still valid provenance |
| `selectedText` | string | yes | non-blank, ≤ 4000 (`SyncLimits.MaxSelectedText`; legacy had no cap); the full selection (the page's `selectedText`; the page refuses a highlight over the cap). The page's `quote` is only its first ≤64 code points, for `locator.quote` |
| `noteText` | string | no | |
| `locator` | locator | no | `epub-cfi`: `value` = CFI, optional `quote` (≤64 code points), optional `prefix`/`suffix` (≤32 code points each; the page's 30-char context) as sibling keys — opaque to the server |
| `color` | string | yes | default `yellow`; not enumerated server-side. The V2 reader's values: `yellow`, `green`, `pink`, `blue` (a highlight) and **`bookmark`** (#1314, below) |
| `deletedAt` | time | server | tombstone; set by `DELETE` |
| `revision`, `createdAt`, `updatedAt` | | server | |

**A note changed on two devices (#2126).** The server only refuses the late write (`stale_revision`). The client decides.
A client whose reader did not edit the note takes the server's note and writes its own change of colour over it. A client
whose reader edited the note compares three values: the note that the reader began from, the note that it last sent, and
the server's note. The server's note is one of the first two, or
the first with a part of the reader's own text after it: the client writes the reader's note. It is another note: the
client keeps the server's note, keeps the reader's text on the device, and asks the reader. The same applies when the
highlight was deleted (`deleted`). Drafts: `apps/web/src/lib/noteDrafts.ts`, by account, book (sha256) and annotation.

**Bookmarks (#1314; owner decision 2026-11-15, ADR-031 "Amended 2026-11-15").** A bookmark is an annotation whose `color` is `bookmark`:
`selectedText` is the first words at the place (≤ 120 UTF-16 units, non-blank as for every annotation), `locator` an
`epub-cfi` over those words with its `quote`, `noteText` null. The server has no rule of its own for it: created,
fed (`/annotations/changes`), own-write-checked and tombstoned as any annotation. Clients: the V2 reader lists it as a
bookmark and never draws it; every list of highlights leaves it out. A build older than #1314 would draw it as a
yellow highlight (accepted: V2 is off in production). Only where an annotation fits: no bookmark on a `page-name`
place (a CBZ, a pre-paginated EPUB) or a PDF page yet ([#1350](https://github.com/mrviduus/textstack/issues/1350)).

### Vocabulary

**Word card** (`vocabulary_words`), keyed by `(language, wordKey)`.

| Field | Type | Req | Rule |
|---|---|---|---|
| `id` | uuid | yes on save | client v4; **if the key already exists the stored card's id wins** and is returned |
| `language` | string | yes | ≤ 16; stored trimmed and lowercased (BCP 47 tags are case-insensitive: `en` and `EN` are one card; the M3 ETL normalises legacy tags the same way) |
| `word` | string | yes | ≤ 200, as the reader saw it. `wordKey`, computed by the server and never sent: `word` with Unicode white space trimmed, then lowercased by the invariant (culture-free) mapping — no case folding (`Straße` and `STRASSE` are two keys), no Unicode normalisation, and a Turkish dotted `İ` stays as it is — legacy's rule, so the ETL reproduces legacy keys. A key with no letter or digit is refused |
| `translation`, `definition` | string | no | ≤ 500 and ≤ 2000; used only when the card is created; changing them is an explicit edit |
| `stage`, `intervalDays`, `consecutiveCorrect`, `nextReviewAt`, `lastReviewedAt` | | server | the schedule (S3) |
| `deletedAt` | time | server | tombstone |
| `revision` | int64 | server | bumped by explicit edit, delete, restore — **not** by reviews or examples |
| `examples` | Example[] | server on read | the examples, in `createdAt` order |

**Example** (since `0026` an element of `vocabulary_words.examples`; an operation id is unique per card, see "operation_id rules")

| Field | Type | Req | Rule |
|---|---|---|---|
| `operationId` | uuid | yes | client v4, one per "save this sentence" |
| `sentence` | string | yes | non-blank, ≤ 1000 |
| `contextualTranslation` | string | no | ≤ 4000 |
| `bookId` | uuid | no | |
| `fileId` | uuid | no | needs `bookId` |
| `chapterKey` | string | no | ≤ 200; needs `bookId`; a resource key in the file, never a DB chapter id |
| `bookTitle` | string | no | ≤ 500; snapshot |
| `id`, `createdAt` | | server | |

**Review** (push only; since `0025` no table keeps it: the card keeps its last answers, `vocabulary_words.last_review_*`)

| Field | Type | Req | Rule |
|---|---|---|---|
| `operationId` | uuid | yes | client v4, one per answer |
| `wordId` | uuid | yes | the server's card id: after a save returns another card's id, the client rewrites its queued reviews to it |
| `reviewMode` | string | yes | non-blank, ≤ 64, client-owned vocabulary |
| `isCorrect` | bool | yes | |
| `responseTimeMs` | int | no | ≥ 0 |
| `clientRecordedAt` | time | yes | at most 5 minutes ahead of the server (ADR-019's skew) |
| `stageBefore`, `stageAfter` | int | server | the schedule the server applied |
| `id` | uuid | server | the `operationId` |

**Replay of an answer (owner decisions 2026-12-03, #1783 S2).** The card keeps the operation ids of its **last 20**
answers, and the payload hash and stage before of the newest. The newest operation id with the same hash → 200, with
the stored `stageBefore` and the card's stage now; with another hash → 409 `operation_conflict` (`current` = the
request, with the stored stages; the stored payload is not kept). One of the other 19 → 200, both stages the card's
(no hash is kept for them). An answer older than the last 20 is applied as a new one. The guest → account merge
puts the guest card's last answers (at most 10) before the account card's and keeps 20, so the guest's device
replays them there; the account card's oldest ones may drop out. The scope is one card: an operation id reused for
another word is a new answer there (201), not `operation_conflict` (rule 4 holds per card).

**S3 — the server computes the schedule.** Trade-off: a client-computed schedule lets an offline
device show the next due date at once, but it needs a TypeScript twin of `SrsEngine` that must stay
bit-for-bit equal, and two offline devices would each send a schedule computed from a stale card. A
server-computed schedule keeps one definition and applies answers in arrival order, each to the
locked card (M1.3 delta 4). Offline, the
client needs no SRS math: a card with an unpushed review in the outbox stays out of the local queue
whatever a pull says, and returns with the server's schedule once the review is accepted. Cost
accepted: two devices answering the same card offline both advance it.

- `next_review_at` = **server receive time** + the computed interval, as legacy does today
  (`VocabularyReviewRecorder`: `now.AddDays(newInterval)` with server `UtcNow`). An answer that sat
  offline for days is scheduled from when it arrived (owner question 9).
- An auto-retire (`SrsEngine.ShouldAutoRetire`) is **not** a delete (owner decision 1): a mastered word
  is learned, not removed. Migration `0001` adds `vocabulary_words.retired_at`; `ListDueAsync` excludes
  retired cards; a retire bumps `revision` and `updated_at` so other devices see it; a tap on the word
  or a re-save never resets the schedule and never un-retires by itself. `deleted_at` stays for an
  explicit delete only. ADR-031 decided item 4 (`is_retired` → `deleted_at`) is amended accordingly.

### Shares and checkpoints (online only)

**Shared chapter** (`shared_chapters`, immutable)

| Field | Type | Req | Rule |
|---|---|---|---|
| `operationId` | uuid | yes | |
| `bookId` | uuid | yes (path) | |
| `fileId` | uuid | no | a version of this book |
| `chapterKey` | string | yes | non-blank |
| `chapterTitle` | string | no | |
| `chapterText` | string | yes | non-blank; bounded (≤ 200 KB) |
| `notes` | json array | yes | may be `[]`; ≤ 64 KB; the elements are below |
| `language` | string | no | |

The server checks only that `notes` is a JSON array. The reading screen sends these elements (`chapterNotes`, `packages/shared/src/lib/discuss.ts`):

- `{ "kind": "highlight", "text", "note"?, "color"? }`: a highlight whose text is in this chapter's text, with the reader's note on it. A short quote (under 30 characters) must also be in the chapter's section. `text` may be cut to 200 code points (`MAX_LIST_TEXT`). A highlight in the cut part of a long chapter is not sent.
- `{ "kind": "position", "fraction" }`: how far the reader is in the book, 0 to 1, at the time of the share. The assistant uses it to know what is a spoiler.

`POST` answers (201, 200 replay) omit `chapterText`, which the caller sent; a 409's `current` keeps it; `GET /shares/{id}` returns it (#1352).

**Checkpoint** (`discussion_checkpoints`; a row is never updated, only deleted on the reader's request)

| Field | Type | Req | Rule |
|---|---|---|---|
| `operationId` | uuid | yes | |
| `bookId` | uuid | yes (path) | |
| `topic` | string | yes | non-blank |
| `readerThoughts`, `assistantSuggestions`, `conclusions`, `openQuestions` | string[] | yes | may be `[]`; **not all four empty**; each ≤ 50 items, total ≤ 32 KB |
| `language` | string | yes | |
| `chapterKey` | string | no | |
| `fileId` | uuid | no | |
| `sharedChapterId` | uuid | no | **same-chapter rule**: the share must be this user's, this book's, and carry the same `chapterKey` and the same `fileId`; a checkpoint that names no `fileId` takes the share's (#1316: the assistant knows the share, not file versions); else 422 `share_mismatch` |

## The revision rule

As `ReadingStateRepository.AdvanceAsync` implements it (M1.2):

1. **First write** (`expectedRevision` null): `INSERT … SELECT FROM book_files … WHERE f.is_current
   FOR SHARE OF f … ON CONFLICT (user_id, book_id) DO NOTHING`. It lands only on the book's current
   file; `FOR SHARE` waits for a replacement in flight and re-checks `is_current`. Revision = 1.
2. **Later write**: `UPDATE … WHERE file_id = @FileId AND revision = @expectedRevision`, revision + 1.
   Of two writers with the same revision exactly one matches.
3. **Losing is not an error**: `RevisionedWrite<T>(Accepted: false, Current)`, where `Current` is the
   stored row or null.
4. The frontier only moves forward (`GREATEST`, locator and fraction as a pair); `completed_at` is
   `COALESCE(old, new)`.
5. **Reset** (`ResetAsync`) is an `UPDATE`, never a delete: frontier and completion cleared, position
   kept, revision + 1. A deleted row would hand revision 1 out again and a stale device would undo it.
6. **Replacement** is gone (#2095): no route replaces a file. A guest merge still leaves earlier versions.
   A write that names an earlier version loses by rule 2's `file_id` guard.

Rule 3 alone cannot say *why*: after a replacement `Current` is null, exactly as for a book that never
had state; after a reset it is a row with a higher revision, exactly as after another device moved.
The endpoint classifies the loss (a `ReadingSyncService` in Application, not the repository):

```
loss (Accepted = false):
  book = library.GetAsync(user, bookId)              → null: 404 book_not_found
  if state.fileId ≠ book.currentFile?.id:
      library has state.fileId as a version of book  → 409 file_replaced
      else                                           → 409 unknown_file
  stored = result.Current
  if expectedRevision ≠ null and stored ≠ null and stored.resetRevision > expectedRevision
                                                     → 409 reset   (a first writer had no frontier to lose)
  else                                               → 409 stale_revision   (stored may be null)
```

**S6 — `reading_state.reset_revision bigint NULL`**: the revision a reset produced. `ResetAsync` sets it
to the new revision in the same `UPDATE`. A writer whose `expectedRevision` is below it lost to a reset.
Without it the server can tell a reset from a move only by comparing frontiers the client last saw,
which it does not have. One `ALTER TABLE` in V2 migration `0001`
([M1.2 delta 1](#in-m12-code-lands-with-m22)); nothing to backfill (V2 is empty).

**Own write, lost response.** A client that retries an accepted write gets `stale_revision`, because
its first attempt already bumped the revision. If `current` equals what it sent (`fileId`,
`currentLocator`, `clientRecordedAt`), it treats the 409 as success and adopts `current.revision`.
Locators are compared **structurally** (jsonb does not keep key order), times as instants. The same
applies to annotations (all sent fields), word edits, resets and restores (resets and restores are
guarded writes: M1.2 delta 2a, M1.3 delta 7).

### The 409 body

One shape for every aggregate, so the client has one parser (a sketch; the examples below are valid
JSON):

```text
{ "code": "…", "message": "…", "revision": 7, "current": { … } | null, "fileId": "…", "currentFile": { … } }
```

`current` is the stored row of the aggregate the write targeted (the full read shape above); `revision`
repeats `current.revision` (null when there is no row). Optional members: `fileId` (the book's current
file id) and `currentFile` (its file version), on reading-state and file codes only; `field` on
`invalid_payload`. As built (M2.6), the two bytes codes carry their facts in `current`:
`{expectedSha256, actualSha256, byteSize}` on `content_mismatch` (`byteSize` = the parts' total) and
`{used, limit}` on `quota_exceeded`. 404s, 411s, 413s and 422s use the same shape.

`stale_revision` — another device moved (or the state never existed for this revision). Client: ADR-019
rule 5 — adopt if it has not restored yet, move if the reader has not moved since, otherwise ask; then
write again with `expectedRevision = revision`.

```json
{ "code": "stale_revision", "message": "Another device saved a newer position.", "revision": 12, "fileId": "0b6a…",
  "current": { "fileId": "0b6a…", "currentLocator": {"version":1,"scheme":"epub-cfi","value":"epubcfi(/6/14!/4/2/1:0)","quote":"It was a bright cold day"},
               "bookFraction": 0.41, "frontierLocator": {"version":1,"scheme":"epub-cfi","value":"epubcfi(/6/16!/4/2/1:0)","quote":"Chapter two begins here"},
               "frontierFraction": 0.44, "completedAt": null,
               "clientRecordedAt": "2026-10-30T18:02:11.000Z", "updatedAt": "2026-10-30T18:02:12.104Z", "revision": 12, "resetRevision": null } }
```

`reset` — the book was restarted elsewhere: the frontier and completion are gone, the position stayed.
Client: drop its local frontier and completion for this book, keep its own current position, and write
it again with `expectedRevision = revision` (it becomes the new frontier).

```json
{ "code": "reset", "message": "The book was restarted on another device.", "revision": 9, "fileId": "0b6a…",
  "current": { "fileId": "0b6a…", "currentLocator": {"version":1,"scheme":"epub-cfi","value":"epubcfi(/6/14!/4/2/1:0)","quote":"It was a bright cold day"},
               "bookFraction": 0.41, "frontierLocator": null, "frontierFraction": null, "completedAt": null,
               "clientRecordedAt": "2026-10-30T18:02:11.000Z", "updatedAt": "2026-10-30T18:05:40.220Z", "revision": 9, "resetRevision": 9 } }
```

`file_replaced` — the file the client names is a superseded version: its locators mean nothing in the
current one, and no write for it can ever land. A first write gets it too (the brief's
`not_current_file` collapses into this code: the client action is the same). `current` is the reading
state on the new file if one exists yet, else null. Client: drop every queued reading-state write for
that file (they stay local; the reader may keep reading the old copy offline) and show "replaced on
another device": fetch the new bytes when `hasContent`, else ask the reader to import the new file.

```json
{ "code": "file_replaced", "message": "This book's file was replaced.", "revision": null, "fileId": "7c1e…",
  "current": null,
  "currentFile": { "id": "7c1e…", "sha256": "9f2c…", "byteSize": 812345, "format": "epub", "hasContent": true } }
```

`unknown_file` — the file id is not a version of this book (or the book has no file: a catalog book).
Client: push the file version first (import or attach), then the state. Any write naming a `fileId`
can get it ([Conflict codes](#conflict-codes)).

```json
{ "code": "unknown_file", "message": "Push the file version before its state.", "revision": null, "fileId": null, "current": null }
```

`deleted` — the target is a tombstone; a tombstone wins over every edit. Client: drop the local edit and
delete locally (for a word: offer restore).

```json
{ "code": "deleted", "message": "This highlight was deleted.", "revision": 4,
  "current": { "id": "5d0f…", "bookId": "…", "fileId": null, "selectedText": "…", "noteText": null, "locator": null, "color": "yellow",
               "createdAt": "2026-10-29T09:12:00.000Z", "updatedAt": "2026-10-30T17:40:00.000Z", "deletedAt": "2026-10-30T17:40:00.000Z", "revision": 4 } }
```

`operation_conflict` — see [operation_id rules](#operation_id-rules).

```json
{ "code": "operation_conflict", "message": "This operation id was used with a different payload.",
  "revision": null, "current": { "id": "e3a9…", "operationId": "2b51…", "sentence": "…", "createdAt": "…" } }
```

## operation_id rules

1. **Per user**, client-generated v4, one per replayable append: example, review, share, checkpoint.
   MCP tools have no outbox; how they form one is in [Endpoints](#endpoints-m22m26). Examples and reviews
   are **per card** (`0026`, `0025`): an operation id reused for another word is a new example or answer there
   (201), not `operation_conflict`.
2. **Retained**: a share's and a checkpoint's UNIQUE `(user_id, operation_id)` lives on the row itself; there
   is no separate operations table and no expiry. An example keeps its operation id in its element of the card,
   for good; a review only as one of the card's last 20 answers.
3. **Same payload → 200 with the stored row** (not 201). The client cannot tell a replay from a first
   success and does not need to. A review is kept only as one of its card's last 20 answers (see "Replay of an answer").
4. **Different payload → 409 `operation_conflict` with the stored row.** That is a client bug (an id
   reused); the client logs it and drops the operation, never retries it with a new payload.
5. **The idempotency check runs before everything else** ([principle 6](#principles)): a replayed
   review of a word deleted since still answers 200.
6. **`payload_sha256`** = lowercase hex SHA-256 of the UTF-8 bytes of the canonical JSON below. The
   **server** computes it from the request; clients never send it. Only the API and the M3 ETL compute
   it, through **one C# function** in Application (`CanonicalPayload.Sha256`), so they cannot disagree.

### Canonical JSON (ADR-031 decided item 4, made precise)

Serialization: **full RFC 8785 (JSON Canonicalization Scheme)** — keys sorted by UTF-16 code units at
every depth, no insignificant whitespace, minimal string escaping, ES6 number formatting (`notes` can
hold objects with fractional pdf rects), UTF-8. `CanonicalPayload` implements all of it and is pinned
by the RFC's test vectors plus our own. **What is hashed is the normalized value as stored**, not the
raw request: whatever the endpoint normalizes before the insert (the computed `wordKey`, UTC times),
the hash sees the normalized form, so a replay compares like with like. On top of it:

| Value | Canonical form |
|---|---|
| Keys | the camelCase wire names in the table below; nothing else (not `operationId`, not the row id, not `userId`) |
| Null / absent | an optional field that is null or absent is **omitted**, so both hash equal |
| Strings | as stored; the endpoint does not trim, case-fold or Unicode-normalize free text, so for those that is as received |
| UUIDs | lowercase, hyphenated (`8-4-4-4-12`) |
| Times | UTC, `yyyy-MM-ddTHH:mm:ss.fffZ` (milliseconds, truncated): `…+02:00` and `…Z` for one instant hash equal |
| Numbers | RFC 8785 / ES6 form (`1`, `0.5`, `1e-7`); top-level fields are integers, nested JSON (`notes`) may be fractional; numbers inside opaque JSON compare as IEEE-754 doubles; a non-finite one is `invalid_payload` |
| Booleans | `true` / `false` |
| Arrays | order kept (checkpoint sections are ordered) |

| Write | Fields in the hash |
|---|---|
| Example | `language`, `wordKey`, `sentence`, `contextualTranslation`, `bookId`, `fileId`, `chapterKey`, `bookTitle` (the card by its key, **not** `wordId`) |
| Review | `reviewMode`, `isCorrect`, `responseTimeMs`, `clientRecordedAt` (not the stages: the server computes them; not `wordId` since `0025`: the card keeps the hash, and a merge moves it to another card) |
| Share | `bookId`, `fileId`, `chapterKey`, `chapterTitle`, `chapterText`, `notes`, `language` |
| Checkpoint | `bookId`, `fileId`, `chapterKey`, `sharedChapterId`, `topic`, `readerThoughts`, `assistantSuggestions`, `conclusions`, `openQuestions`, `language` |

Shares and checkpoints hash the write as the request gives it (the same bytes the row stores). The hash is kept for good: deleting a share sets its checkpoints' `sharedChapterId` to null but leaves their `payload_sha256`, so a retry still naming the deleted share replays. The ETL hashes a migrated row as migrated.

An example hashes its card's key because a save-by-key request hashes before it knows which card
the key resolves to (the endpoint saves the word, then adds the example to the card it got back,
whatever id the client sent).

Example: a review `{"wordId":"5E1…","isCorrect":true,"reviewMode":"multiple_choice","responseTimeMs":null,"clientRecordedAt":"2026-10-30T20:15:03.5+02:00"}`
hashes the bytes
`{"clientRecordedAt":"2026-10-30T18:15:03.500Z","isCorrect":true,"reviewMode":"multiple_choice"}`.

ETL (M3): a migrated example or review hashes the same fields from the migrated row, after the case
merge: the survivor's `language` + `word_key` for examples, its final `word_id` for reviews, and
`client_recorded_at = created_at` truncated to ms. A replay of a legacy operation would match.

## Conflict codes

Who classifies a loss: reading state, the `ReadingSyncService` ([The revision rule](#the-revision-rule));
annotations, the M2.2 endpoint (M1.3 delta 1); a word id held by another user, the endpoint mapping
23505 (M1.3 delta 6).

| Code | HTTP | Writes | Body | Client does |
|---|---|---|---|---|
| `stale_revision` | 409 | reading-state PUT and reset, annotation PUT, word PATCH and restore | `current` = stored row (may be null) | state: ADR-019 adopt/move/ask, then rewrite; annotation/word: own write → success, else re-apply changed fields onto `current`, retry once, then keep the server's |
| `reset` | 409 | reading-state PUT | `current` with `resetRevision` | drop local frontier/completion; resend position with new revision |
| `file_replaced` | 409 | reading-state PUT; parts/content for a non-current file | `fileId`, `currentFile` | drop queued state writes and uploads for the old file; offer fetch/import |
| `unknown_file` | 409 | every write naming a `fileId` (reading state, annotation, example, share, checkpoint, parts, content) | — | push the file version first; keep the write queued |
| `chapter_not_found` | 409 | reading-state PUT, annotation PUT with a `textstack-*` locator, insight POST: the key is not in the file's synced TOC, or no TOC is synced (ADR-033) | — | drop the write — the chapter keys changed (resume from `bookFraction`) |
| `chapter_ahead` | 409 | chapter text GET (ADR-043): the chapter is past the one after the reader's | — | ask the reader, then send `ahead=true` |
| `chapter_unreadable` | 422 | chapter text GET: not an EPUB, or its text does not parse | — | the reader shares the chapter |
| `deleted` | 409 | annotation PUT, word save/PATCH, example add, review | `current` = tombstone | drop the edit, delete locally; word: offer restore |
| `operation_conflict` | 409 | example, review, share, checkpoint | `current` = stored row | log, drop the operation |
| `duplicate_file` | 409 | book PUT | `current` = the existing book with those bytes | re-key as for a merge map (local entry, local store, outbox: book id and file id); drop the import |
| `book_removed` | 409 | file PUT (replace/attach), parts, content | `current` = the removed book | drop the write |
| `id_conflict` | 409 | any create | — (no row: it may be another user's) | mint a new id, retry |
| `share_mismatch` | 422 | checkpoint | — | send the matching share or none |
| `content_mismatch` | 422 | content complete | `current` = `{expectedSha256, actualSha256, byteSize}` | re-hash locally; re-upload all parts |
| `quota_exceeded` | 413 | parts (advisory), content complete (decides) | `current` = `{used, limit}` (bytes) | tell the reader storage is full; keep the book local; parts already sent are deleted on a refused complete |
| `length_required` | 411 | parts | — | send each part with its `Content-Length` (never chunked) |
| `incomplete_upload` | 400 | content complete | — | a part is missing (e.g. dropped by a restart): re-send **all** parts, then complete again |
| `book_not_found` | 404 | anything under a book, and every write naming a `bookId` (examples, sessions) | — | push the book first (outbox order); if the book is gone locally too, drop |
| `not_found` | 404 | annotation/word/example/share/checkpoint by id | — | an id the server never had: its create is still queued → keep; else drop |
| `no_content` | 404 | content GET | — | the server holds no bytes: show "import the file" |
| `invalid_payload` | 400 | any | `field` | client bug: log, drop |
| `v2_unavailable` | 503 | any `/me/v2/*` | `Retry-After` | pause sync; reading is unaffected |
| `account_required` | 403 | every friends route (#1758) and every grants route (#1763), and the publication routes (ADR-041) | — | a guest: offer to create an account |
| `already_friends` | 409 | friend request PUT | — | show the reader as a friend; drop the request |
| `grant_limit` | 409 | grant PUT | — | show "A book can have 5 readers at most." |

## File sync upload protocol

Opt-in per book (Story B5): the opt-in is the act of uploading, from a device that holds the bytes.
There is no server flag; other devices see `currentFile.hasContent`.

**Order: metadata, then bytes.**

1. **sha256 first.** `GET /me/v2/books/by-sha256/{sha256}` → `FindBySha256Async` (owner-scoped, live
   books, current files). 200 → the book exists: adopt its ids locally, no import. 404 → import.
2. **Import metadata** `PUT /me/v2/books/{bookId}` with the book and its first file (no bytes): 201.
   Replay → 200 when the book is the user's **and** the import's `file.id` is any version of it, so a
   replay after a replacement does not turn into `id_conflict` → new id → duplicate book (#1065,
   [M1.2 delta 2](#in-m12-code-lands-with-m22)). Another live book already has those bytes as its
   current file → 409 `duplicate_file`. Check and insert run under
   `pg_advisory_xact_lock(hashtext(user_id::text || sha256))`, so two devices importing the same bytes
   at once cannot both win (no UNIQUE, by design).
3. **Bytes, only if the reader opted in**: `PUT …/files/{fileId}/parts/{index}` for each part, then
   `POST …/files/{fileId}/content {partCount}`. The server joins the parts, checks SHA-256 and size
   against the file row, moves the result to its storage key, and sets `server_storage_key`. Already
   stored → 200 at once (replay). Mismatch → 422 `content_mismatch`, parts deleted. A part missing
   (e.g. dropped by a restart) → 400 `incomplete_upload`; the client re-sends all parts.
4. **Download** `GET …/files/{fileId}/content`: the bytes with HTTP range support (a dropped download
   resumes for free); 404 `no_content` when not stored.

**S4 — parts, resumable.** V2 reuses the legacy **protocol** (`ChunkedUploadStore`:
client-chosen upload id, `{index:D5}.part`, Cloudflare's ~100 MB request cap, `MaxSingleUploadBytes`
= 80 MB), with **the file id as the upload id**: no init call, no DB row, stale sweep after 1 day. It
does **not** reuse the legacy store or quota: those parts live under `Path.GetTempPath()`
(`ServiceCollectionExtensions.Content.cs`), which every deploy's api restart drops, and the quota reads
legacy EF tables (`UserBookService.CheckQuotaAsync`), which ADR-030 forbids V2 to depend on. V2 parts
live under the persistent volume (`Storage:LibraryRoot`/`uploads/`); the V2 quota is computed over V2
`users` and `book_files` (owner question 2).

The client picks the part size, ≤ `maxPartBytes` from `GET /status`. STATUS's "RN cannot slice an
opaque `file://`" looks out of date for the retained copy: expo-file-system 57's `File.open()` returns
a `FileHandle` with a settable `offset` and `readBytes(n)`, and `books/<sha256>.epub` lives in the
app's own documents dir. **Verified (M2.7, Android emulator)**: a `readBytes` `Uint8Array` goes
through RN `fetch` as a request body intact (the complete's sha256 check passed) — RN sends a typed
array as base64 over the bridge, so the mobile client caps a part at 8 MB whatever `maxPartBytes`
allows (an 80 MB part would peak near 200 MB on Hermes). The fallback, if a device ever disagrees:
write each part to a cache file (`FileHandle.writeBytes`) and send it with the native
`File.upload()` (`httpMethod: 'PUT'`, binary). Web sends `Blob.slice` parts as today.

| Option | For | Against |
|---|---|---|
| One request (native `File.upload`, streamed, progress, iOS background) | no JS memory, simplest client | > ~100 MB refused by Cloudflare; a failure restarts the whole book |
| **Parts, retried per part, restart after a kill** (chosen) | reuses a protocol that exists; a flaky link re-sends one part | a kill mid-upload re-sends from part 0 |
| Resumable (server lists stored parts, client skips them) | survives kills | one more endpoint and a part-listing contract; no evidence yet that 80 MB uploads die mid-way |

**Resume (added 2026-12-01):** `GET …/files/{fileId}/parts` returns the stored indexes and sizes. A
client that finds its book without content (an earlier upload broke) lists them and sends only the
other parts. A stored part of the wrong size is sent again. The complete's sha256 check stays the only
proof: after a `content_mismatch` the retry sends every part. The protocol did not break.

**Replacement** of a file is gone (#2095): no client called the route.

Bytes attach only to the **current** file: parts and content for a non-current file → 409
`file_replaced`, for an unknown one → 409 `unknown_file`; `AttachContentAsync` writes
`WHERE is_current` (M1.2 delta 4).

**A removed book** (`removed_at` set; owner question 11):

| Accepts (a device reading offline may sync after the removal) | Refuses with 409 `book_removed` |
|---|---|
| reading state, annotations, examples, sessions | attach a file, parts, content |

**Storage key** (plan §4.5): `library/{userId[..2]}/{userId}/{bookId}/{fileId}.{epub|pdf}` relative to
`Storage:LibraryRoot`. As built (M2.6), a guest merge releases an old version's bytes: its
`server_storage_key` is cleared in the merge's transaction and the bytes deleted after the commit,
best-effort (the orphan sweep collects a failed delete), so the quota is exact at commit. The baseline's
column comment ("cleared only once its file is deleted") says the opposite order and is frozen; the next V2
migration's `COMMENT ON COLUMN` corrects it.

**As built (M2.6).**
- `Storage:LibraryRoot` is `/library` (`./data/library` on api and worker), its own persistent volume
  outside the public `/storage` root (#1110), so the keys `library/…` and the parts
  `uploads/{userId}/{fileId}/{index:D5}.part` survive an api restart and nothing serves them; the
  `/storage/library|uploads` 404 in `UserStoragePolicy` and nginx stays as defense in depth. Every key is built from ids and the stored
  `format`, never from client text. Book bytes are served `Cache-Control: private, no-store`.
- **Quota** = `SUM(byte_size)` of the user's files with `server_storage_key` set, against legacy's tier
  limits and `storage_limit_override_bytes`. A part checks it cheaply (stored + this file's size); the
  complete decides inside `AttachContentAsync`'s transaction, which takes `pg_advisory_xact_lock` on
  the user id, so concurrent completes cannot together pass the limit.
- **Order of writes.** Attach: lock, checks, row update, place the bytes, commit (a failed place rolls
  the row back). Cover: stage beside the target, update the row, move into place.
- **Sweeps** (the worker, transitional ingestion host), on their own clocks whatever the queue: about
  once a minute, upload parts untouched for a day (the api never sweeps) and the stuck-jobs gauge; once
  a day, every file under `library/` older than an hour that no `server_storage_key` or
  `cover_key` names, then empty directories older than an hour. That one orphan sweep collects
  whatever lost its row (a commit that failed after the place, a merge's dropped guest copies, a failed
  delete). A removed book keeps its bytes (removal is a hide). An account delete lists the user's keys,
  deletes the V2 rows, then the user's directories and any listed key outside them (`V2IdentityMirror`).
- **Parts.** Not summed against the file's `byteSize`: stray parts of an earlier chunking (another
  `maxPartBytes`, another device) must not block a new one; the complete checks size and sha256. A
  complete that finds a part missing re-reads the row: a concurrent complete stored it → 200. Parts go
  on success, `content_mismatch`, `quota_exceeded` and `file_replaced` (a superseded version is never
  uploadable again); they stay on `incomplete_upload` and `book_removed` (the worker's sweep deletes them).
- **Extraction failures.** A file the extractor cannot read fails its job. Anything that throws (disk,
  database) leaves the job processing: the stuck reclaim retries it, and 3 attempts end it.
- A merge releases the guest's superseded and duplicate bytes (the matched books' files, deleted after the
  commit, best-effort); the account's own files keep their keys wherever they sit (reads go through the
  key; an account delete removes them by key).
- The parts route reads the raw body (no JSON binder); the global body cap (500 MB) is above `maxPartBytes`.

## Pull and push

**S2 — pull: one change feed per aggregate.**

`GET /me/v2/{library|reading|annotations|vocabulary}/changes?cursor=&limit=` → `{ items, cursor, hasMore }`.

- Rows ordered by `(updated_at, id)`, keyset-paged; tombstones included (`removedAt`, `deletedAt`).
- The cursor is the last row sent `(updated_at, id)`, or — on the final page, when that row is
  younger — pull time − 30 s; a pull reads from exactly after it: a write transaction that took `now()` before a row the previous pull saw,
  but committed after it, is still delivered. A pulled row **always replaces** the client's cached
  server copy of that row (revision is a write count, not recency: reviews change a schedule without
  one, state restarts at 1 after a replacement, books have none); the client's unpushed outbox
  entries overlay the cached copy. Re-delivery is harmless.
- `ponytail:` overlap window. A write transaction longer than 30 s could be missed until its row
  changes again; a per-user change sequence if that ever happens.
- `cursor` absent = full pull. Cursors are opaque base64; the client stores one per aggregate.
- What each feed carries:

| Feed | Rows | Watermark |
|---|---|---|
| `library` | books incl. removed, each with `currentFile` | `books.updated_at` — bumped by **every** library write: import, attach content, remove, checkpoint-saving, metadata edit |
| `reading` | `reading_state` rows | `reading_state.updated_at` |
| `annotations` | annotations incl. tombstones | `annotations.updated_at` (bumped on delete) |
| `vocabulary` | words incl. tombstones, each with its **live** examples | `vocabulary_words.updated_at`, bumped by every example add and review (M1.3 does; a re-save never changes an existing card) |

Each feed is one `ListChangedAsync(userId, since, afterId, limit)` per repository (M1.2 deltas 4–5,
M1.3 deltas 2–3).

There is no example delete in V2's first release (M1.3 has none; examples go with their card). Should one
be added, it needs no tombstone of its own: a word arrives with its full live example set, and the
client replaces its examples for that word (keeping its own unpushed ones, which live in the outbox).
Not pulled (S7): reviews (history), sessions (push only), shares, checkpoints, insights (online lists).

Trade-off: a per-user change cursor (one sequence, one feed) gives exact ordering but needs every write
of every table to append to a log in the same transaction — a second write path to keep consistent. Four
feeds over the rows themselves need nothing new beyond the `updated_at` bumps listed above.

**Push: an outbox per device**, drained in order, one request per entry (S1):

1. books and file versions → 2. reading state, sessions → 3. annotations → 4. words → 5. examples,
reviews. Bytes uploads run beside the queue and never block it. A child pushed before its parent gets
404 `book_not_found` / 409 `unknown_file` and stays queued.

Retrying the whole outbox is safe: creates are keyed by client id (replay → 200), edits by revision
(own write → success, see [The revision rule](#the-revision-rule)), appends by `operation_id`. An
entry leaves the outbox on 2xx or on a code whose action is "drop"; on 5xx/network it stays, with
backoff. `ponytail:` per-item requests; a batch endpoint when a first sync of hundreds of words
measurably hurts.

Backoff (#1186) is a per-entry count per app session, not a timer, although a pass runs about 10 s
after every save. Every error of an entry that does not end the pass counts: any 4xx/5xx other than
503 without a code the client handles, a local error, a child's `unknown_file` / `book_not_found`
(the book is pushed first; a server that keeps saying so is not asked forever), an in-pass conflict
retry that is exhausted. Offline, any 503 (`v2_unavailable` or not: the server is down), a failing
pull and a session change end the pass and count nothing. Known limit: one entry answered 503, or
failing at fetch level, ends the pass for the entries after it too. After `MAX_FAILURES` (5, mobile
`localLibrary.ts`) an entry of any kind is **kept, never dropped**, and no longer read by the pass
(a skipped annotation also keeps shadowing the server's newer version of it until retried). Failures
never park: `blocked` (shown as is) holds only a terminal refusal (`invalid_payload`, `duplicate_file`
without the book, `id_conflict` twice): "<status> <code>: <server message, clipped>", a local
error's name only; that book's children stay queued and cost no request; a park is cleared when
the server turns out to hold the book. The count resets: on the first pass of every session (screen
mounted, another user: an outage heals itself on the next launch, and a poisoned entry costs at most
`MAX_FAILURES` requests per session), when the row is saved again (a save landing mid-push is a new
gen, not counted), on an identity change (which also queues every book whose park it clears), and on
**"Try again"**: the library shows a book as not synced when it is parked or its entry or any child's
is skipped; "Try again" unparks and queues a parked book (one not parked is not re-sent) and retries
all its entries from zero. A merge-map re-key keeps counts and parks.

## Guest → account merge

Server-side, in one transaction at sign-in (M2.5), as a cross-user system operation with its own name
(`IAccountMergeRepository.MergeAsync(guestId, accountId, tx)`, data-access.md rule 7; M1.4 delta 2).

**How rows move.** PKs are global (`pk_books(id)`, `pk_book_files(id)`, `pk_vocabulary_words(id)`), the
ownership FKs are composite, `ON DELETE CASCADE` and mostly not deferrable, and `ON CONFLICT` exists
only on `INSERT`: "insert under the account, move children, delete the guest row" cannot be built
(the insert collides on the PK; the delete cascades the children away). And ADR-014 swallows class-23
errors and skips the **whole** merge, so one constraint violation orphans every guest row.
Decision (S6, [M1.2 delta 1](#in-m12-code-lands-with-m22); owner question 12): migration `0001` adds
**`ON UPDATE CASCADE` to every composite `(user_id, …)` FK**, so
reparenting is `UPDATE <parent> SET user_id = @account WHERE user_id = @guest` and children follow,
keeping their client ids (ADR-031 rule 3). Order inside the transaction:

1. Delete guest leaf rows whose `operation_id` / `client_session_id` already exists on the account
   (the cascade would otherwise collide on `UNIQUE (user_id, …)`), counting them in the merge log.
2. Matched books and words (below): move their children onto the account's row
   (`UPDATE … SET user_id, book_id|word_id`), then delete the emptied guest row.
3. Reparent everything else by `UPDATE … SET user_id` on parents.
4. On every moved row: `updated_at = now()` (other devices of the account must see it in their
   feeds); recompute `payload_sha256` through `CanonicalPayload` where a hashed field changed
   (`bookId`, `fileId`, `wordId`, `sharedChapterId`).
5. File bytes do not move (as built, M2.6): `server_storage_key` embeds the user id (plan §4.5), and a
   moved row keeps its key wherever it sits — every read and delete goes through the key, and an account
   delete removes the account's bytes by key. The merge releases the guest's superseded and duplicate
   bytes (the matched books' files): their keys are cleared in the merge and the bytes deleted after the
   commit, best-effort; the orphan sweep collects a failed delete.
   `textstack-*` locators move with their rows without a `book_chapters` check (M2.7a): when the
   account holds the same bytes but never uploaded them, its file has no chapters yet, so a merged
   locator names a key that file lacks. Same bytes extract to the same keys (slug of title + index),
   so it resolves once the account uploads the bytes — which the transitional reader needs anyway.

| Aggregate | Rule |
|---|---|
| Books | Match on **current file sha256, live books only** (the `FindBySha256Async` rule). Match → keep the account's book; the guest book's annotations, sessions, examples, shares, checkpoints, insights move onto it; the guest's file rows move as **non-current** versions of the account's book (provenance for annotations anchored in them), except a guest file with the same sha256 as the account's current file, whose references remap to that file. No match → the book is reparented with its id. |
| Reading state | Only for matched books (unmatched ones move as is). Winner = **newer `clientRecordedAt`** (revision counts writes, it is not recency). Frontier = max(both frontiers, winner's position), so `ck_reading_state_frontier_ahead` holds even against a reset side with no frontier. `completedAt` follows the winner; `resetRevision` = the account's (a reset on the account is never lost). `fileId` = the account's current file. **Revision = max(both) + 1**. Only one side has state → it moves as is. |
| Annotations | Reparented; ids unchanged. |
| Vocabulary | Match on `(language, wordKey)`. Survivor id = **the account's**. Fields from the live side: both live → the account's card and schedule; account tombstone + guest live → the account's row revived with the guest's fields and schedule; guest tombstone → the account's row as is. The guest card's examples join the survivor's, in `createdAt` order, except an example whose operation id the survivor has (the account's stays; a different hash is an anomaly). The guest card's last answers come first in the survivor's list (see "Replay of an answer"). Revision = max + 1. No match → reparented with its id, its examples and its last answers. An example on a matched book names the account's book, and the account's file when it named the guest's same-bytes file. |
| Sessions | Reparented; `book_id` remapped for matched books. |
| Insights | Reparented; a `(book, chapter)` clash **loses nothing** (owner decision 7): the newer `updated_at` becomes the current `book_insight`, the other is kept as a `discussion_checkpoints` row (topic = its question or "merged insight", in full as built below, `language` `und`). Checkpoints merge as separate rows. |
| Shares, checkpoints | Reparented; `book_id` remapped. Same-chapter rule still holds (shares move with their checkpoints). |

**`operation_id` and `client_session_id` collisions.** The UNIQUE is per user (per card for examples), so moving guest rows
can collide only when the same id exists on both sides. Random v4 ids do not collide; the real case is
one device that pushed the same outbox entry under both identities. Step 1 deletes the guest's copy
before anything moves: the account's row stays (`payload_sha256` differing is logged as an anomaly,
not an error).

**What the client sees.** The sign-in response carries
`merge: { books: { guestId: accountId }, files: { guestId: accountId }, words: { guestId: accountId } }`
— only ids that changed. `files` matters: a queued state write still naming the guest's file would
get `unknown_file`, and "push the file first" would then **replace** the account's current file and
delete its reading state. The client then rewrites book, file and word ids in its outbox and local
store by that map, clears every cursor and does a full pull, and keeps its outbox. Every revision it
cached is now stale (every merged row is max + 1, every account row it never saw is new), so its
queued edits come back `stale_revision` and follow [Conflict codes](#conflict-codes): reading state
through ADR-019 (never yank a reader who moved), annotations and words by re-applying the local change
once. Nothing local is lost.

**As built (M2.5a).**
- `merge` is on the `/auth/login` and `/auth/google` response only when legacy merged the
  guest, `Features:V2Api` is on, the V2 merge committed and some id changed; otherwise the field is absent.
  A non-current file of a matched book keeps its id and is not in the map.
- The losing insight of a clash becomes a checkpoint: conclusions = its text, reader thoughts = its
  question, open questions and assistant suggestions empty (since #1777 a retired chapter review is not
  kept), `language` `und`.
- A reading state counts only on its book's current file; `completedAt` is the winner's as it is.
- The guest's credentials die with it (sessions, reset codes, device logins, OAuth requests and grants,
  MCP keys: one minted under a guest session on a shared device must not become the account's); agent
  runs move. An in-place promotion (`/auth/register` with a guest session) is mirrored too.
- V1 sign-in, register and account delete wait at most 10 s on V2.

**Owner decisions (2026-11-02).**
- No real users on V2 before M5, so no outbox: V2 is test-only, and the mirror runs after the legacy commit, best-effort.
- A failed mirror loses the guest's V2 rows that have no legacy twin (the ETL cannot recreate them); it is logged at Error, never fails sign-in.
- The losing insight is preserved in full as a checkpoint (above); `book_insight` has no language, so the checkpoint's is unknown → `und`.

## Sign-out, account deletion, quota (owner decisions 2, 3)

- **Sign-out wipes ALL local V2 data** (amended 2026-11-12, owner, #1070; replaces the 2026-11-02 text
  "keeps guest books … offers to sync first or export"): every book file and every row of the local
  library (books, reading state, highlights, outbox, cursors) and its owner — no guest books are kept.
  Before it, the client pushes its outbox once (bounded, no button, no pulls), then, when something
  exists only on the device (a book whose file the server lacks, a change not sent), warns with the
  counts and lets the reader cancel; a check that fails or times out warns too. There is no export.
  The local library records its owner and whether that owner is a guest:
  - **nobody** (never synced, or wiped): the first identity that syncs takes it, rows included;
  - **the same user**: kept;
  - **a guest**: carried to whoever comes next (guest → account by the merge map, guest → new guest),
    never wiped by an identity change; if the merge-map adoption failed, the first sync forgets only
    what the server told the guest and sends the device's own rows to the new identity;
  - **another real account**: wiped **at sign-in** (where the identity is authoritative; no server
    needed), the loss accepted and logged with the counts; until that wipe has run, every sync pass of
    the other account is refused (nothing pulled, pushed or recorded) — a sync pass never wipes.

  Sign-out and account deletion are different actions: deletion is `DELETE FROM users` on the server
  (ADR-031 rule 9) and the same local wipe. Client: R6 (#1070), rules in `packages/reader/README.md`.
- **Quota**: V2 bytes count against the same tier limits, computed over V2 `users` / `book_files`
  (never through legacy EF, ADR-030). A file is counted once: while legacy still holds the bytes it is
  legacy's; at cutover the ETL moves the key and the count moves with it. No double counting.
- **As built (M2.5b, `V2AuthService`, unwired until M5.1).** What a client sees:
  - Sign-out revokes that session.
  - A password reset signs everything out: every session, MCP keys, OAuth grants, and device logins
    approved but not yet redeemed. Access tokens already issued still work for up to 60 minutes.
  - A refresh token presented again after it was rotated (past a 30 s grace) revokes every session
    rotated from it; a sign-in older than 90 days must sign in again.
  - Google never signs in to another account by its email: a taken email is `EmailTaken`.
  - Admin and reader refresh tokens are not interchangeable.

## What old clients see

- Legacy routes keep legacy semantics: until M5 they talk to the legacy database; after M5 through the
  shim (plan §5.4). They never return a V2 code or body. A V2 409 exists only under `/me/v2/*`, which no
  old build calls.
- V2 routes live under **`/me/v2/*`** (temporary prefix, renamed at M5.4), mapped only when
  **`Features:V2Api`** is on. A V2 client with a session (PathGates answers 401 without one) probes
  `GET /me/v2/status` once per app start: 404 = V2 off (sync stays legacy), 200 = `{ "maxPartBytes": … }`.
- **V2 readiness gates V2 endpoints only (#1053)**: a V2 database that is behind, unreachable or not
  created answers 503 `v2_unavailable` on `/me/v2/*` and leaves sign-in, the legacy library and the
  catalog serving. Never a startup dependency.
- `X-App-Version` is logged on every request by the existing `AppVersion` middleware; the shim adds
  route + outcome (plan §5.4). No minimum V2 client version is enforced in M2.
- Request bodies are not versioned: fields are only ever added; a breaking change is a new route.

## Endpoints (M2.2–M2.6)

All under `/me/v2`, `Features:V2Api`, V2 readiness filter (#1053), user or guest session required
(PathGates already 401s `/me/*`). Not public, so not in `routes.public.txt`.

| Slice | Method · path | Request | Responses |
|---|---|---|---|
| M2.2 | `GET /status` | — | 200 `{maxPartBytes}` |
| M2.2 | `GET /library/changes` (every feed alike) | `cursor`, `limit` (default 200, max 500) | 200 feed |
| M2.2 | `GET /books/by-sha256/{sha256}` | — | 200 book · 404 |
| M2.2 | `PUT /books/{bookId}` | book + `file` | 201 · 200 replay · 409 `duplicate_file` / `id_conflict` |
| M2.2 | `PATCH /books/{bookId}` | `expectedRevision`, `title?`, `author?`, `language?`, `description?`, `genre?`, `publishedYear?`, `tags?` | 200 (revision + 1, bumps `updated_at`) · 409 `stale_revision` · 404 |
| M2.6 | `PUT /books/{bookId}/cover` · `GET /books/{bookId}/cover` | image bytes, `Content-Type` `image/jpeg` \| `image/png` \| `image/webp`, ≤ 2 MB (client-extracted; the server checks size and the type's magic bytes, never parses the EPUB) | PUT: 200 book (`hasCover`) · 400 `invalid_payload` · 404 `book_not_found` · 409 `book_removed`. GET: 200 bytes, `Cache-Control: private, max-age=31536000` and an `ETag` of the book's `updatedAt` (the URL stays: ask with `?v={updatedAt}` after a change) · 404 `not_found` (no cover) / `book_not_found` |
| M2.2 | `DELETE /books/{bookId}` | — | 204 (idempotent) · 404 |
| M2.2 | `GET /reading/changes` · `GET /books/{bookId}/reading-state` | — | 200 · 404 |
| M2.2 | `PUT /books/{bookId}/reading-state` | reading state | 200 state · 409 `stale_revision` / `reset` / `file_replaced` / `unknown_file` / `chapter_not_found` (M2.7a, `textstack-position-v1`) · 404 |
| M2.2 | `POST /books/{bookId}/reading-state/reset` | `{expectedRevision}` | 200 state · 409 `stale_revision` (own write if `current` is the reset) · 404 |
| M2.2 | `PUT /reading/sessions/{clientSessionId}` | session | 201 · 200 replay · 404 `book_not_found` |
| #1366 | `GET /stats?period=week\|month\|halfyear\|year&tz=<IANA>` | — | 200 `{period, from, to, minutes, daysRead, currentStreak, bestStreak, bars[{start, minutes}]}` (the period holding today in `tz`: week Mon–Sun, calendar month, halfyear = this month and the 5 before it, calendar year; a session counts on its start day, future ones not yet; `minutes` = sum of the bars; streaks all time; Postgres resolves `tz`) · 400 `invalid_payload` (`period`, `tz`) |
| M2.2 | `GET /annotations/changes` | — | 200 feed |
| M2.2 | `PUT /annotations/{id}` | annotation | 201 · 200 · 409 `stale_revision` / `deleted` / `unknown_file` / `chapter_not_found` (M2.7a, `textstack-anchor-v1`) / `id_conflict` · 404 `book_not_found` |
| M2.2 | `DELETE /annotations/{id}` | — | 200 tombstone (idempotent) · 404 |
| M2.3 | `GET /vocabulary/changes` · `GET /vocabulary/due?limit=` | — | 200 |
| M2.3 | `PUT /vocabulary/words` | word (`id`, `language`, `word`, `translation?`, `definition?`) + optional `example` | 201 card · 200 existing card (id may differ) + `example: "added" \| "replayed"` · 409 `deleted` / `operation_conflict` / `unknown_file` / `id_conflict` · 404 `book_not_found`. Both halves are idempotent and run in turn: an example whose `operationId` conflicts still leaves the card created (409 `operation_conflict`, `current` = the stored example); on a tombstone the example is asked first, so a replay answers 200 with the tombstone and `example: "replayed"` |
| M2.3 | `GET /vocabulary/words/{id}` | — | 200 card with its examples (tombstone included) · 404 `not_found`. The read an editor without a local copy (the MCP bridge) needs for `expectedRevision` |
| M2.3 | `PATCH /vocabulary/words/{id}` | `expectedRevision`, `translation?`, `definition?` | 200 · 409 `stale_revision` / `deleted` |
| M2.3 | `DELETE /vocabulary/words/{id}` · `POST /vocabulary/words/{id}/restore` | restore: `{expectedRevision}` | 200 (a lost restore whose card is live: its own write, 200) · 409 `stale_revision` · 404 `not_found` |
| M2.3 | `POST /vocabulary/reviews` | review | 201 `{review, word}` · 200 replay of one of the card's last 20 answers · 409 `operation_conflict` / `deleted` · 404 `not_found` |
| M2.4 | `POST /books/{bookId}/shares` · `GET /books/{bookId}/shares` · `GET /shares/{id}` (#1316: one share with its text, the caller's own only) · `DELETE /shares/{id}` | share | 201 · 200 replay · 409 `operation_conflict` / `unknown_file` · 404 `book_not_found` / `not_found` · 204 |
| M2.4 | `POST /books/{bookId}/checkpoints` · `GET /books/{bookId}/checkpoints?chapterKey=&cursor=&limit=` (wire: `{items, cursor, hasMore}`, the feeds' `ChangeFeedDto`; `cursor` null on the last page; paged internally by M1.4's `CheckpointPage`) · `DELETE /checkpoints/{id}` | checkpoint | 201 · 200 replay · 400 `invalid_payload` (`sharedChapterId` without `chapterKey`) · 409 `operation_conflict` / `unknown_file` · 422 `share_mismatch` · 404 `book_not_found` / `not_found` · 204 |
| M2.4 | `PUT /books/{bookId}/checkpoint-saving` | `{enabled}` | 200 |
| M2.6 | `PUT /books/{bookId}/files/{fileId}/parts/{index}` | bytes, `Content-Length` ≤ `maxPartBytes`, `index` 0–999 | 200 `{index, size}` · 411 `length_required` · 400 `invalid_payload` (index, part over `maxPartBytes`) · 413 `quota_exceeded` · 409 `file_replaced` / `unknown_file` / `book_removed` · 404 `book_not_found` |
| M2.6 | `GET /books/{bookId}/files/{fileId}/parts` | — | 200 `[{index, size}]` by index (`[]` when none) · 409 `file_replaced` / `unknown_file` / `book_removed` · 404 `book_not_found` |
| M2.6 | `POST /books/{bookId}/files/{fileId}/content` | `{partCount}` (1–1000) | 200 file (also a replay: already stored, no quota check) · 422 `content_mismatch` (parts deleted) · 400 `incomplete_upload` (parts kept) · 413 `quota_exceeded` (parts deleted) · 409 `file_replaced` (parts deleted) / `unknown_file` / `book_removed` (parts kept) · 404 `book_not_found`. Success queues the transitional extraction for `epub`/`pdf` |
| M2.6 | `GET /books/{bookId}/files/{fileId}/content` | `Range` | 200/206 (`Accept-Ranges`, the current version or a merged-in older one still stored; `Cache-Control: private, no-store`, `nosniff` and a sandbox CSP, as `/storage`) · 404 `no_content` (no key, or the bytes missing on disk: logged as drift) · 409 `unknown_file` · 404 `book_not_found` |
| ADR-033 P3 | `PUT /books/{bookId}/files/{fileId}/toc` | the file's `toc` array (shape above) | 204 (overwrite, unversioned, last writer wins; any version, removed book or not; a change to the current file's TOC bumps the book's `updatedAt`, never `revision`; the same TOC again bumps nothing) · 400 `invalid_payload` (`toc`) · 409 `unknown_file` · 404 `book_not_found` |
| M2.6, ADR-033 | `GET /books/{bookId}/files/{fileId}/chapters` | — | 200 `{items: [{chapterKey, chapterNumber, title, depth, fraction}]}`: the file's written `toc` entries, `chapterNumber` = array index; empty until a reader writes one (a free-form older row reads as none) · 409 `unknown_file` · 404 `book_not_found`. One chapter's text has its own route (ADR-043, below) |
| ADR-043 | `GET /books/{bookId}/chapters/{chapterKey}/text` (rate limit `chapter-text`, 60/min per user) | `ahead` (`true`: past the next chapter too) | 200 `{bookId, fileId, chapterKey, title, text, ahead, stopsAtPlace}`, from the current EPUB file, kept nowhere · 409 `chapter_ahead` / `chapter_not_found` / `book_removed` · 422 `chapter_unreadable` · 404 `book_not_found` / `no_content` |
| #1752 | `GET /catalog/search?q=` · `GET /catalog/works/{workKey}` (`SearchEndpoints.cs`; rate limit `catalog`, 30/min per user) | `q` 1–200 characters; `workKey` as `OL893415W` | search: 200 `{items: [{workKey, title, author, coverId, firstPublishYear}]}`; work: 200 the same plus `description` · 400 `invalid_payload` (`q`, `workKey`) · 404 `not_found` · 502 `catalog_unavailable` (Open Library failed or took over 5 s). Open Library answers, cached 1 h |
| #1752 | `GET /wishlist` · `PUT /wishlist/{id}` · `DELETE /wishlist/{id}` | PUT: `{workKey, title, author?, coverId?}` | GET: 200 `{items}` newest first. PUT: 201 · 200 replay or the reader's item for the same work (its id may differ) · 400 `invalid_payload` · 409 `id_conflict` (the id names another work of the same reader; since 0023 an id is unique per reader, so another reader's id is 201). DELETE: 204 · 404 `not_found` |
| #1758 | `GET /friends` · `PUT /friends/discoverable` (`FriendsEndpoints.cs`; account only: a guest gets 403 `account_required` on every friends route, and an assistant credential, `tsk_` or `tso_`, gets 403 `insufficient_scope`) | PUT: `{discoverable}` | GET: 200 `{discoverable, friends: [{userId, name, avatarUrl}], incoming: [{id, fromUserId, fromName, fromAvatarUrl, bookTitle, createdAt}], outgoing: [{id, toUserId}]}`; only pending requests. PUT: 204 · 400 `invalid_payload` |
| #1876 | `GET /catalog/suggest/readers?q=` (rate limit `suggest`, 120/min per user) · `GET /catalog/suggest/catalog?q=` (rate limit `catalog`) (`SearchEndpoints.cs`) | `q` 1–200 characters | readers: 200 `{items: [{title, author, readers, friends}]}`, at most 5, one per title key, counted over the whole key as the card counts, discoverable accounts only: a friend's book matches any words of its soft key or title; a discoverable stranger's only the start of the key, from 3 letters (privacy); never a title the caller has, nor the caller's book granted to a friend; the start of the title first, then friends; empty for a guest or under 2 characters; an assistant credential gets 403 `insufficient_scope`. catalog: 200 `{items: [{workKey, title, author, coverId, firstPublishYear}]}`, the first 5 of the Open Library search, empty under 3 characters · 400 `invalid_payload` · 502 `catalog_unavailable` (catalog only) |
| #1876 | `GET /catalog/readers?title=` (rate limit `catalog`) | `title` 1–500 characters | as `/catalog/works/{workKey}/readers`, with no work key: the card of a readers' book that Open Library does not have |
| #1758, #1771 | `GET /catalog/works/{workKey}/readers?title=` (rate limit `catalog`) | `title` 1–500 characters; an `author` parameter is ignored | 200 `{items: [{userId, name, avatarUrl, isFriend, requested, fraction, canAsk, bookTitle}]}`, at most 50, friends first: the accounts, not the caller, with a live book of the same title key (#1875, `books.title_key`: case, dashes, quotes, spaces and the subtitle after ":" do not count). `bookTitle` is the reader's own title of that book. A reader is a discoverable account, a friend of the caller or not. `fraction` (0–1) is a friend's place in a matching book that the two share, a live grant either way (the latest reading state of those copies); null before they open it, for a book they do not share, and always for a stranger. No author match: Open Library and book files write authors differently. `workKey` is checked, not matched · 400 `invalid_payload` |
| #1771 | `POST /catalog/readers/counts` (rate limit `reader-counts`, 60/min per user) | `{works: [{workKey, title, author?}]}`, at most 50; `author` is not matched | 200 `{items: [{workKey, readers, friends}]}`: one item per work, in the order of the request (a repeated work repeats). A work with a blank title, or a title or author over 500 characters, gets 0 and 0. `readers` = how many accounts the readers list of that title has (without its limit of 50); `friends` = the caller's friends among them. One query for the whole list · 400 `invalid_payload` (`works`: missing or over 50; `works[i]`: null; `works[i].workKey`) |
| #1758 | `PUT /friend-requests/{id}` (rate limit `friend-requests`, 10 per day per user) | `{toUserId, workKey?, bookTitle?}` | 201 `{id, fromUserId, toUserId, status, bookTitle}`; the receiver's linked Telegram chat gets it with the buttons Friends and Cancel, and each live sign-in of the receiver with a push token gets a push (#1796) (best effort, no retry). `bookTitle` is kept only when the receiver is discoverable and has a live book of that title (their spelling, at most 200 characters), else null · 200 (no Telegram message) with a row already there: a replay; the caller's pending request; the receiver's pending request to the caller, which this accepts (`status` `accepted`: the two are friends); the caller's request the receiver declined in the last 30 days (`status` `cancelled`, no new request) · 409 `already_friends` / `id_conflict` · 404 `not_found` (the receiver is not discoverable and has no published book (ADR-041), a guest, or the caller) · 400 `invalid_payload`. **Between friends** (#1801, "Ask to read"): only a request whose `bookTitle` names a book the receiver has (not a granted one), and only to a discoverable receiver: 201 as above, and its accept shares the book. The 30-day pause and the mutual accept do not apply between friends. With no `bookTitle`, a book the receiver does not have, or a receiver who is not discoverable: 409 `already_friends` |
| #1796 | `PUT /push-token` (account only) | `{token, refreshToken}`: the phone's FCM token, 1–4096 characters, and the refresh token of its own sign-in | 204: that sign-in holds the token, and no other row does · 404 `not_found` (the refresh token is not a live sign-in of the caller: a refresh rotated it meanwhile, so the app sends again) · 400 `invalid_payload` (`token`, `refreshToken`) |
| #2018 | `POST /books/{bookId}/send-to-kindle` (`KindleEndpoints.cs`; account only; rate limit `send-to-kindle`, 20 per day per user) | — | 204: the current file went by e-mail to the Kindle address of `/me/kindle` (with no `ResendApiKey`, nothing is sent; an OAuth token is refused) · 404 `book_not_found` · 409 `book_removed` · 403 `not_own_book` (a book a friend shared) · 422 `format_not_accepted` (not EPUB or PDF) · 413 `file_too_large` (over 28 MB) · 409 `kindle_address_missing` · 409 `no_content` · 502 `send_failed` |
| #1790 | `POST /feedback` (account only; rate limit `feedback`, 10 per day per user) | `{text, app}`: 1–5000 characters, and where it comes from ("android 1.2.0 (121)", "web", "assistant"), at most 100 | 201 `{number, url}`: the public GitHub issue (label `feedback`; the text, the app, "From an account"; no email, name or id) · 503 `feedback_unavailable` (no token on the server) · 502 `feedback_unavailable` (GitHub refused or did not answer: the app keeps the text) · 400 `invalid_payload` (`text`, `app`) |
| #1758 | `POST /friend-requests/{id}/decide` | `{decision: "friends" \| "cancel"}` | 200 `{id, fromUserId, toUserId, status, bookTitle, share}` (`share`: on the accept of a request for a book, `shared`, `limit` or `no_content`, else null; `accepted`: the two are friends, and a request that names a book also lets the sender read the receiver's book of that title, as `PUT /books/{id}/grants/{friendUserId}` does (#1798); `cancelled`); a request decided before answers as it is · 404 `not_found` (no such request to the caller) · 400 `invalid_payload` |
| #1758 | `DELETE /friends/{friendUserId}` | — | 204, also when the two are not friends: the requests of the pair are deleted, and every live grant between the two ends, in both directions, as `DELETE /books/{bookId}/grants/{friendUserId}` does. Each reader's next pull drops the books |
| ADR-036 | `PUT /friends/{userId}/block` · `DELETE /friends/{userId}/block` (account only, as the friends routes) | — | 204, also for an unknown account or a repeat. PUT: ends the friendship, the requests that wait and the grants between the two; then neither is in the readers, the counts or the suggestions of the other, and a friend request answers 404. DELETE ends the caller's own block. `GET /friends` lists the caller's blocked readers in `blocked: [{userId, name, avatarUrl}]` |
| ADR-036 | `POST /reports` (rate limit `reports`, 10 per day per user) | `{userId, reason: "harassment" \| "impersonation" \| "content" \| "other", text?}`, `text` at most 2000 characters | 204: the email to the founder went · 400 `invalid_payload` · 404 `not_found` (no such account) · 503 `report_unavailable`: it did not go, send it again |
| #1763 | `GET /books/{bookId}/grants` (`FriendsEndpoints.cs`; account only, as the friends routes; [ADR-036](../architecture/adr/ADR-036-friends-and-book-grants.md)) | — | 200 `{items: [{userId, name, avatarUrl, canRead, mode}]}`: every friend of the caller; `canRead` = a live grant of this book; `mode` = `book` or `together`, null without a grant · 404 `not_found` (not the caller's own live book, or a granted book) |
| #1763 | `PUT /books/{bookId}/grants/{friendUserId}` (rate limit `book-grants`, 100 per day per user, shared with DELETE) | none, or `{mode?: "book" \| "together"}`: no mode makes a new grant `book` and keeps the mode of a live one | 201 `{userId, name, avatarUrl, canRead, mode}`: the friend gets a `books` row and a `book_files` row that name the owner's stored file (no copy of the bytes); after a revoke, the friend's old book with the same file comes back (`removedAt` null, the same ids), and the feeds carry its reading state and annotations again, with the same revisions · 200 the same, a live grant already there, now in the named mode · 400 `invalid_payload` (another mode) · 404 `not_found` (not a friend, not the caller's own live book, or a granted book) · 404 `no_content` (the server holds no bytes of the current file) · 409 `grant_limit` (5 live grants) |
| #1763 | `DELETE /books/{bookId}/grants/{friendUserId}` (rate limit `book-grants`) | — | 204, also when no live grant exists: the grant gets `revoked_at`, the friend's book gets `removedAt`, and the friend's next pull drops it |
| #1763 | `GET /books/{bookId}/companions` | — | 200 `{items: [{userId, name, avatarUrl, fraction}]}`: the other readers of a shared book, not the caller. For the owner: the live grantees. For a grantee: only the owner, never the other grantees. `fraction` (0–1) comes from each one's reading state of their own book, null when none. Empty for a book that is not shared · 404 `not_found` (not the caller's book) |
| ADR-036 | `GET /books/{bookId}/shared-materials` (account only, as the friends routes; `no-store`) | — | 200 `{highlights: [{id, selectedText, noteText, color, cfi, createdAt}], notes: [{id, chapterKey, text, source, createdAt}], flashcards: [{id, chapterKey, question, answer, createdAt}]}`: the owner's materials of the caller's granted book in the mode `together`; `cfi` = the `value` of an `epub-cfi` locator, else null; no bookmarks · 404 `not_found` in every other case |
| ADR-041 | `PUT /books/{bookId}/publication` (`FriendsEndpoints.cs`; account only, as the friends routes) | — | 200 `{publishedAt}`: the book is on the caller's public profile; a repeat keeps the first time · 404 `not_found` (not the caller's own live book, or a granted book) |
| ADR-041 | `DELETE /books/{bookId}/publication` | — | 204, also when the book is not published |
| ADR-042 | `GET /books/{bookId}/link` (`FriendsEndpoints.cs`; account only, as the friends routes) | — | 200 `{key, version}`: the key of the book link, always the same for a book, and a version that changes with the title, author, description, cover or the sender's name · 404 `not_found` (not the caller's own book, or a friend's) · 404 `no_content` (the server has no file) |

**`operation_id` names a logical operation** (owner decision 13): a retry of the same save reuses the
id; a new, deliberate save mints a new one. Never one per network attempt, never a hash of the payload
(a new operation with the same sentence is a second example, and sharing again makes a
new snapshot — `0000_baseline.up.sql`, comment on `shared_chapters`). MCP
tools have no client outbox, so the write tools take `operationId` from the host as a required
parameter; a host that retries a tool call passes the same id. For `add_vocabulary_words` each
word's id is derived from it and the word, so a retry replays in any word order (M2.3). Note: while
the bridge still calls legacy (its V2 flag off) it tolerates a missing `operationId`, since legacy has
no idempotency to lose; that is a transition allowance, not the contract.

**Deferred provenance FKs.** `book_id`/`file_id` on examples, shares, checkpoints and annotations are
`DEFERRABLE INITIALLY DEFERRED`: a bad id fails at **commit** (23503), which would surface as a 500
and an outbox that retries forever. Every write naming a `bookId`/`fileId` checks both first and
answers `book_not_found` / `unknown_file` (M1.3 delta 8, M1.4 delta 1); no endpoint maps a
commit-time 23503.

Plan alignment: #1065 (import replay) lands with `PUT /books/{bookId}` in **M2.2**, not M2.6 — the
metadata import is M2.2's, only the bytes are M2.6's. #1067 (explicit V2 transaction) is needed by M2.2
(replace + state) and M2.5 (merge); M2.3 avoids it with a schedule callback (M1.3 delta 4).

## Changes required

### In M1.2 code (lands with M2.2)

- **1.** **Done 2026-11-01** — migration `0001_sync_protocol_deltas` (#1086); what landed, item by item,
   is ADR-031 "Amended 2026-11-01". `books.revision` and `book_files.content_removed_at` are columns
   only until M2.2/M2.6 write them.
- **2.** `ImportAsync` replay-safe (#1065, **scope widened**): the book is the user's and the import's
   `file.id` is any version of it → return the stored book; anything else under that id →
   `id_conflict`. The sha256 check and the insert run under
   `pg_advisory_xact_lock(hashtext(user_id::text || sha256))` (`duplicate_file`).
- **2a.** `ResetAsync(userId, bookId, expectedRevision)`: guarded like a write; stale → lost + current.
- **2b.** `ReplaceFileAsync(…, replacesFileId)`: the stored current file must equal it (null = no file),
   else a `FileReplaced` outcome; a removed book → `BookRemoved`.
- **3.** `ReplaceFileAsync` replay: file id already current → return it (`Replayed`); exists, not current →
   a `FileReplaced` outcome instead of a PK exception.
- **4.** **Done 2026-11-01** (M2.2), except the two marked: `ILibraryRepository` gains
   `GetFileAsync(userId, bookId, fileId)` (classify `file_replaced` vs
   `unknown_file`), `AttachContentAsync(userId, bookId, fileId, storageKey)` (`WHERE is_current`, book
   not removed; **done with M2.6**, taking the quota limit and the callback that places the bytes inside its transaction), `SetCheckpointSavingAsync(userId, bookId, enabled)` (**lands with
   M2.4**), `UpdateMetadataAsync` (revision-guarded, owner decision 5),
   `ListChangedAsync(userId, since, afterId, limit)` (removed books included). **Every** library write
   bumps `books.updated_at` — attach and checkpoint-saving too, or `hasContent` never reaches other
   devices; so does every transitional extraction job status write (#1118), or the feed's `ingestion` never does.
- **5.** **Done 2026-11-01** (M2.2) — `IReadingStateRepository.ListChangedAsync(userId, since, afterId, limit)`;
   the replace-time delete moves here with the shared transaction (#1067).

### M1.3 as merged (annotations, vocabulary) — what M2.2/M2.3 add

Reconciled against the M1.3 code. Kept as is (no delta): `RevisionedWrite<T>(Accepted, Current)`
(`Application.Common`, also M1.2's reading state); tombstone delete bumping `revision` +
`updated_at`, and a tombstone that refuses every later write; an annotation's book, file and locator
left to the schema (a bad one is the FK's 23503, a broken invariant the endpoint pre-checks);
`SaveWordAsync(userId, word)` → `SavedWord(Created|Existing|Deleted|IdConflict, Word?)`, the card
only: the example is a separate `AddExampleAsync` on the returned card, both idempotent, so no
atomicity is needed; a re-save never changes an existing card's translation/definition (only
`UpdateWordAsync` does); word `revision` only on update/delete/restore, `updated_at` on review and
example add; `WriteResult<T>(Created|Replayed|OperationConflict|Deleted|NotFound|ShareMismatch, Row?)`
(`Application.Common`) with a replay answered even on a tombstone; `next_review_at` = server time +
interval; the caller supplies `PayloadSha256`; `userId` first on every method.

1. **Annotation codes are derived by the M2.2 endpoint**, not the repository. Before the write it
   checks the book (`ILibraryRepository.GetAsync`) and the file (`GetFileAsync`, M1.2 delta 4): book
   missing → 404; `fileId` not a version of it → `unknown_file` (the repository would surface the FK's
   23503). On `Accepted = false`: `Current` is a tombstone → `deleted`; `Current` null → the id is
   another user's → `id_conflict`; `Current` equal to what was sent → own write, 200; otherwise
   `stale_revision`. `DeleteAsync` false → `GetAsync`: a tombstone answers 200, none 404.
2. **M2.2:** `IAnnotationRepository.ListChangedAsync(userId, since, afterId, limit)`, tombstones included.
3. **M2.3:** `IVocabularyRepository.ListChangedAsync(userId, since, afterId, limit)`, tombstones
   included, each card with its examples (as `GetWordAsync` loads them).
4. **Done in M1.3:** `RecordReviewAsync(userId, review, schedule, ct)` as below. *Was:* **M2.3 — the
   schedule must be computed from the locked card.** Then `RecordReviewAsync` locks the
   card (`FOR UPDATE`) but applies a `ReviewSchedule` and `StageBefore` the caller computed from an
   earlier, unlocked read: two devices answering one card at once both compute from the same stage and
   the second overwrites the first. Change: `RecordReviewAsync(review, Func<VocabularyWord,
   ReviewSchedule> schedule, ct)` — after the replay and tombstone checks the repository reads the
   locked card, calls `schedule` (the Application service passes `ISrsEngine.Calculate`; the math stays
   out of the repository), and fills `StageBefore`/`StageAfter` itself. Smaller than threading a
   transaction through (#1067), same guarantee.
5. **M2.3 — example hash per [Canonical JSON](#canonical-json-adr-031-decided-item-4-made-precise)**:
   `language` + `wordKey`, not `wordId` (the open point M1.3 raised). No repository change: the service
   computes `wordKey` before calling `SaveWordAsync` and `AddExampleAsync`.
6. **Done in M1.3:** a word id taken by another card (any user's) with no card under the key is
   `WordSaveOutcome.IdConflict` (the create's `ON CONFLICT DO NOTHING` has no arbiter); the endpoint
   maps it to 409 `id_conflict`.
7. **M2.3 — `RestoreWordAsync(userId, wordId, expectedRevision)`**, guarded like `UpdateWordAsync`.
8. **M2.3 — example `bookId`/`fileId`** are checked before `AddExampleAsync`
   (`book_not_found` / `unknown_file`): today a bad one fails at commit with 23503, pinned by M1.3's
   tests as a broken invariant; the endpoint makes it a client error instead.

### M1.4 as merged (shares, checkpoints) — what M2.4 adds

Kept as is (no delta): the shared `WriteResult<T>(Outcome, Row)` (`Application.Common`; shares
and checkpoints use Created|Replayed|OperationConflict|ShareMismatch); share delete unlinks checkpoints in one transaction; `ICheckpointRepository.ListAsync(userId,
bookId, chapterKey?, limit, CheckpointCursor? after)` → `CheckpointPage(Items, Next)`; shares listed
newest first, unpaged (a book has few); the caller supplies `PayloadSha256`. Insights and review
questions are online-only and outside this protocol.

1. **M2.4 — `bookId`/`fileId`** are refused by the deferred FKs at commit (`PostgresException`
   23503) for shares and checkpoints, pinned by M1.4's tests. The endpoint checks both first
   (`ILibraryRepository.GetAsync` / `GetFileAsync`) and answers 404 `book_not_found` / 409
   `unknown_file`; it never maps a commit-time 23503.
2. **M2.5:** no merge logic in these repositories; the guest merge is one `IAccountMergeRepository`.

## Bug Report

Reading state and library (M1.2):

- **Reset vs move indistinguishable**: `ResetAsync` only bumps `revision`; a stale writer sees the
  same loss as after a move. Needs `reset_revision` (S6).
- **`ResetAsync` is unguarded**: a replayed reset after another device advanced resets again
  (M1.2 delta 2a).
- **Replacement loss looks like "no state"**: `ReplaceFileAsync` deletes `reading_state`, so a stale
  write returns `Accepted=false, Current=null`. Classified by the endpoint
  ([The revision rule](#the-revision-rule)); the repository contract is fine, but its callers must not
  read `Current == null` as "nothing happened".
- **`ImportAsync` / `ReplaceFileAsync` throw on replay** (`pk_books` / `pk_book_files`): #1065 covers
  import only; replace has the same gap.
- **`ReplaceFileAsync` has no precondition** (`LibraryRepository.cs`): two offline replacements are
  silent last-writer-wins. `replacesFileId` fixes it.
- **Plan §8 vs #1065**: the issue defers import idempotency to "the M2 import endpoint (upload flow,
  M2.6)"; the metadata import is M2.2's.
- **The V2 merge as first written could not be built**: global PKs + non-deferrable `ON DELETE
  CASCADE` composite FKs + `ON CONFLICT` only on `INSERT`; ADR-014 then skips the whole merge on any
  class-23 error. Fixed by S6's `ON UPDATE CASCADE`.

Annotations and vocabulary (M1.3, schema comments):

- **Review schedule computed outside the lock** (`RecordReviewAsync`): concurrent answers to one card
  lose an SRS step. Fixed in M2.3 (M1.3 delta 4).
- **Retired = deleted — resolved by owner decision 1 (`retired_at`, migration `0001`)** (ADR-031 decided item 4 vs the `vocabulary_words` comment "re-saving a deleted
  word needs an explicit restore" vs legacy "reader-tap unretires", `SrsEngine.ShouldAutoRetire`):
  mastered words become tombstones and lose the tap-to-resurface path. Owner question 1.
- **An example has no delete** (`0026`: an element of its card has no `deleted_at`). Every example add bumps the
  card's `updated_at`, so the feed carries it.
- **`annotations.deleted_at` comment** "how long it is kept is not decided": decided here (forever, S8).

Clients and legacy (R2, R6, STATUS):

- **Fixed (#1078, 2026-11-10): client ids are not UUIDs**: `library.mjs` `randomId()` = `lb_<base36>`, `page.mjs` highlight id =
  `h<base36 ms>` (two highlights in one ms collide). ADR-031 rule 3 needs v4 UUIDs. Now `uuid.mjs` `uuidV4()`
  (getRandomValues) on the page and the web host, Expo's `uuid.v4` on the RN host.
- **Fixed (#1078, 2026-11-10): position quote cut by UTF-16 units**: `page.mjs:173` `.slice(0, 64)` can split a surrogate pair;
  the lone half is not valid UTF-8, so the stored quote changes and resume reports a mismatch. Now cut by
  code points (`store.mjs` `quoteOf`).
- **Fixed (#1078, 2026-11-10): highlight `quote` is the full selection** (`page.mjs:276`), but `locator.quote` is capped at 64
  (`is_locator`): the selection belongs in `selectedText`. Prefix/suffix have no home in ADR-031; this
  PDD puts them in the envelope as opaque siblings (ADR-031 says so, amended 2026-11-10). Now the
  page stores `selectedText` (full selection, refused over 4000) beside a ≤64-code-point `quote`.
- **STATUS "Mobile chunked upload: RN cannot slice an opaque `file://`"** is stale for app-owned files:
  expo-file-system 57 `File.open()` → `FileHandle.offset` + `readBytes`. Still true for a picker's
  `content://` URI, which V2 copies to staging first anyway.
- **Legacy chunked parts live in `Path.GetTempPath()`** (`ServiceCollectionExtensions.Content.cs`):
  every deploy restarts the api and drops in-flight parts; the legacy client sees "a part is missing".

## Owner decisions (2026-10-30)

The thirteen questions this PDD left open, answered by the owner; each is applied in the section it
concerns and, where it touches the schema, listed under migration `0001` above.

1. **Mastered words are retired, not deleted**: `retired_at`; tombstones only for an explicit delete; a
   tap or re-save never resets learning.
2. **Quota = V2 tiers** over V2 tables; no byte counted twice across the cutover.
3. **Sign-out** wipes account data, keeps guest books, never drops unsynced data silently (warn, offer
   sync/export); sign-out ≠ account deletion. *Amended 2026-11-12 (owner, #1070): sign-out wipes all
   local V2 data, guest books included, after one push and a warning with the counts (no export); a
   library owned by another real account is wiped at that account's sign-in, the loss logged, and its
   sync passes are refused until then; a guest's library carries over. See "Sign-out, account
   deletion, quota".*
4. **Covers**: the client extracts and uploads; the server checks size/format; no server EPUB parsing.
5. **Metadata edits are revision-guarded** (`books.revision`); no unguarded LWW anywhere a client edits.
6. **"Stop syncing this file"** existed until #2095 (M2.6): server bytes deleted, local copies, metadata and reading
   data kept; `content_removed_at` stops any client from re-uploading on its own.
7. **Merge keeps both insights**: the newer is current, the other becomes a checkpoint row; checkpoints
   merge as separate rows.
8. **No re-anchoring** of old highlights into a replacement file in the first release; open for later.
9. **`next_review_at` from server receive time** — a deliberate simplification: a late offline answer
   shifts the schedule.
10. **Two offline replacements → 409 `file_replaced`** (`replacesFileId`). Gone with the route (#2095).
11. **A removed book accepts reading data** (state, annotations, examples, sessions) but is never
    restored, nor its files, automatically.
12. **Client ids survive the merge**; `ON UPDATE CASCADE` is allowed as the mechanism, but the merge
    itself checks uniqueness collisions and ownership explicitly — the FK implements no merge rule.
13. **`operation_id` per logical operation**: a retry reuses it, a new deliberate save mints a new one;
    neither a nonce per network attempt nor a payload hash. MCP write tools take it from the host.

ADR-029 Decision 4: the owner supports the direction of **limited native file serving from an https
origin** for the reader's bytes (R4 recommendation); R5/R6 design it.
