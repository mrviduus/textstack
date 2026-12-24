/**
 * The web app's V2 client (#1025 M2.7): the probe, the session's V2 cache, and the user-book API —
 * library, upload, the transitional chapter reader, reading state — mapped onto the shapes the
 * pages render (`api/userBooks.ts` is its front). Wire calls are `@textstack/shared`'s `syncApi`; the place and anchor
 * mappings are shared (`locators`), and so are the book client and the upload sequence
 * (`createBooks`, `uploadFile`, #1121); this file caches, maps and gives them its IO.
 */
import {
  syncApi, SYNC_OFF, shelfFileSummary, isShelfBook, resumeChapterOf, createBooks, uploadFile, FileUploadError, mb, sha256Of, sharedByOf,
  type Book, type ChapterHeading, type FileChapters, type ReadingState, type Word,
  type SyncSwitch,
} from '@textstack/shared'
import { API_BASE } from './client'
import { settleSyncSession, syncSessionSettled, rearmSyncSession } from '../lib/syncSession'
import { describeBook } from '../lib/describeBook'
import type { UserBook, UserBookDetail, UploadResponse } from './userBooks'

// ---- The switch ---------------------------------------------------------------------------------

let probe: Promise<SyncSwitch> | null = null
let known: SyncSwitch = SYNC_OFF
/** The server answered this start's probe: `known` is its answer, not the default. */
let answered = false
/**
 * `GET /me/v2/status`, once per app start, started by the session (AuthContext, the moment a user
 * is set): 200 on (with the part size uploads use), 404 / 503 / offline off for this start (an
 * upload asks again). Only a 401 is asked again with the next session.
 */
export function startSyncProbe(): Promise<SyncSwitch> {
  settleSyncSession()
  probe ??= syncApi.probeSync().then(
    (s) => {
      answered = true
      return (known = s)
    },
    () => { probe = null; return SYNC_OFF },
  )
  return probe
}

export { settleSyncSession }

/** The probe's answer: waits for the session bootstrap and an in-flight probe; off without a session. */
export async function syncSwitch(): Promise<SyncSwitch> {
  if (!probe) await syncSessionSettled()
  return probe ?? SYNC_OFF
}

/** The probe's answer if this start has one, else null (not asked yet, or in flight): the reader route picks at once. */
export const syncAnswer = (): boolean | null => (answered ? known.enabled : null)

// ---- The session's V2 cache ---------------------------------------------------------------------

/**
 * Everything this tab caches from V2, per signed-in account: `reset()` on sign-out and on an
 * account change, so the next account never reads the previous one's books. ponytail: memory
 * only, a full pull per load; R6 is the local store.
 */
export const syncStore = {
  /** The last library pull, by book id: a book's current file. */
  books: new Map<string, Book>(),
  /** The last reading pull, by book id: the reader's place in each book. Null before the first pull. */
  states: null as Map<string, ReadingState> | null,
  /** A file's chapters, once its extraction succeeded (they never change after). */
  chapters: new Map<string, FileChapters>(),
  /** The vocabulary cards last read or written, by id (the shared V2 vocabulary's). */
  cards: new Map<string, Word>(),
  /** Bumped by `reset()`: an answer that outlived it is the previous account's (`whileCurrent`). */
  epoch: 0,
  reset() {
    for (const cache of [this.books, this.chapters, this.cards]) cache.clear()
    this.states = null
    syncApi.forgetPulls()
    this.epoch++
  },
}

/** Tests only: a fresh app start (no probe, no session settled, an empty cache). */
export function resetSyncForTests() {
  probe = null
  known = SYNC_OFF
  answered = false
  rearmSyncSession()
  syncStore.reset()
}

/** A full pull of a feed, shared by every caller while one is in flight (`@textstack/shared`). */
export const pullFeed = syncApi.pullFeed

/** The shared V2 book client (`@textstack/shared` books) on this tab's store; `whileCurrent` is its epoch guard (#1155). */
const bookClient = createBooks({
  books: syncStore.books,
  chapters: syncStore.chapters,
  epoch: () => syncStore.epoch,
})
export const {
  resetSince, whileCurrent, pullBooks, liveBook, bookChapters, removeBook, originalFileUrl, completeBook, uncompleteBook,
  setDescription,
} = bookClient

// ---- Library ------------------------------------------------------------------------------------

const isPdf = (b: Book) => b.currentFile?.format === 'pdf' && b.currentFile.hasContent

/** The fields the shelf row and the book page share. */
function baseBook(b: Book) {
  return {
    id: b.id,
    title: b.title,
    slug: '',
    language: b.language ?? 'en',
    author: b.author,
    description: b.description,
    coverPath: syncApi.bookCoverUrl(b),
    genre: b.genre,
    errorMessage: null,
    createdAt: b.createdAt,
    hasOriginalPdf: isPdf(b),
    fileFormat: b.currentFile?.format ?? null,
    sharedBy: sharedByOf(b),
  }
}

/**
 * A Library row: the server's book and the reader's place in it. One mapping for the web (the feeds) and the Android
 * app (the device database, #2084).
 */
export const shelfBook = (b: Book, place: Pick<UserBook, 'completedAt' | 'progressPercent' | 'progressUpdatedAt' | 'progressChapterSlug'>): UserBook =>
  ({ ...baseBook(b), ...shelfFileSummary(b.currentFile), ...place, tags: b.tags })

/**
 * Android (#2084): the books of the device database are the last library pull: a book's page does not pull the feed
 * again. Dropped when the session changed while `work` ran.
 */
export const keepBooks = (work: Promise<Book[]>) => whileCurrent(work, (items) => {
  syncStore.books.clear()
  for (const b of items) syncStore.books.set(b.id, b)
})

/**
 * The uploads shelf: live books only, each with its status and the reader's place — two feed pulls,
 * no per-book call: the feed's file carries its status and chapter count; `/chapters` is the reader's.
 * `show`: the shelf of the last pull, at once, before the server answers.
 */
export async function getShelfBooks(show?: (books: UserBook[]) => void): Promise<UserBook[]> {
  if (syncStore.states && syncStore.books.size > 0) show?.(shelfOf([...syncStore.books.values()], syncStore.states))
  const [list, reading] = await Promise.all([
    pullBooks(),
    whileCurrent(pullFeed<ReadingState>('reading'), ({ items }) => { syncStore.states = new Map(items.map((s) => [s.bookId, s])) }),
  ])
  return shelfOf(list, new Map(reading?.items.map((s) => [s.bookId, s])))
}

function shelfOf(list: Book[], stateOf: Map<string, ReadingState>): UserBook[] {
  return list.filter(isShelfBook).map((b): UserBook => {
    const file = b.currentFile
    const state = stateOf.get(b.id)
    return shelfBook(b, {
      completedAt: state?.completedAt ?? null,
      progressPercent: state ? state.bookFraction : null,
      progressUpdatedAt: state?.updatedAt ?? null,
      progressChapterSlug: state ? resumeChapterOf(state, file ? syncStore.chapters.get(file.id)?.items : undefined) : null,
    })
  })
}

/** Where the reader is in a file: a part of the server's reading state, or what the phone knows (#2088). */
export type BookPlaceInFile = Pick<ReadingState, 'fileId' | 'frontierFraction' | 'completedAt'> & { bookFraction: number | null }

/** The book page. One mapping for the web (the server's answers) and the Android app (the device database, #2088). */
export function bookDetail(b: Book, chapters: ChapterHeading[], state: BookPlaceInFile | null): UserBookDetail {
  const inFile = state?.fileId === b.currentFile?.id ? state : null
  return {
    ...baseBook(b),
    status: shelfFileSummary(b.currentFile).status,
    totalWordCount: null,
    publishedYear: b.publishedYear,
    // The chapter key is the chapter's id and slug on V2: highlights and vocabulary name it.
    chapters: chapters.map((c) => ({ id: c.chapterKey, chapterNumber: c.chapterNumber, slug: c.chapterKey, title: c.title, wordCount: null, depth: c.depth, fraction: c.fraction, section: c.section })),
    toc: null,
    updatedAt: b.updatedAt,
    completedAt: state?.completedAt ?? null,
    // #1907: the chapter marks on the book page.
    fileId: b.currentFile?.id ?? null,
    atFraction: inFile?.bookFraction ?? null,
    frontierFraction: inFile?.frontierFraction ?? null,
    pageCount: b.currentFile?.pageCount ?? null,
    hasFile: !!b.currentFile?.hasContent,
  }
}

/** What the book page shows and only the server knows: the current file's chapters, and the reader's place. */
export async function chaptersAndState(b: Book): Promise<[ChapterHeading[], ReadingState | null]> {
  // ponytail: one reading-state read per book open for `completedAt`; the library feed could carry it (#1118).
  const [toc, state] = await Promise.all([bookChapters(b), syncApi.getReadingState(b.id).catch(() => syncStore.states?.get(b.id) ?? null)])
  return [toc.items, state]
}

/**
 * The book page: the server's book, its chapters and the reader's place in it. `show`: the page as the last pulls know
 * it, at once; `waiting`: its chapters are not known yet.
 */
export async function getBookDetail(id: string, show?: (book: UserBookDetail, waiting: boolean) => void): Promise<UserBookDetail> {
  const known = syncStore.books.get(id)
  if (known && isShelfBook(known) && syncStore.states) {
    const toc = known.currentFile && syncStore.chapters.get(known.currentFile.id)
    show?.(bookDetail(known, toc?.items ?? [], syncStore.states.get(id) ?? null), !toc)
  }
  const reset = resetSince()
  const b = await liveBook(id)
  const [chapters, state] = await chaptersAndState(b)
  if (state && !reset()) syncStore.states?.set(id, state)
  return bookDetail(b, chapters, state)
}

/**
 * A V2 file's bytes for the V2 reader (#1225): online only, no cache. The shared client's call (cookie, 401
 * refresh + retry once, ApiError on non-2xx, a network failure as its `isNetworkError` ApiError).
 */
export const fetchFileBytes = syncApi.getContent

export type { MarkOutcome } from '@textstack/shared'
export { FileUploadError }

// ---- Upload -------------------------------------------------------------------------------------

/** The reader-facing message of a failed V2 upload; null when the error is not one of these. */
export function uploadErrorMessage(err: unknown, t: (key: string, vars?: Record<string, string | number>) => string): string | null {
  if (!(err instanceof FileUploadError)) return null
  if (err.code === 'content_mismatch') return t('upload.v2.contentMismatch')
  return t('upload.v2.quotaExceeded', { used: mb(err.quota?.used ?? 0), limit: mb(err.quota?.limit ?? 0) })
}

/** Above it, the web hash streams (`sha256Of`): ~7× slower than the browser's digest, but flat memory. */
const DIGEST_IN_MEMORY_BYTES = 64 * 1024 * 1024

/**
 * Lowercase hex SHA-256 of the file. Up to 64 MB the browser's own digest (fast, the file in memory); a
 * bigger book a 1 MB slice at a time, never whole in memory (a 500 MB book in the Android WebView: ~2 s on desktop).
 */
export async function sha256Hex(file: Blob): Promise<string> {
  if (file.size > DIGEST_IN_MEMORY_BYTES) {
    return sha256Of({ size: file.size, read: async (at, length) => new Uint8Array(await file.slice(at, at + length).arrayBuffer()) })
  }
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(await file.arrayBuffer()))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

type SendPart = (url: string, part: Blob, onLoaded: (loaded: number) => void) => Promise<unknown>

/**
 * An upload on V2: the shared sequence (`@textstack/shared` upload) over this tab's IO — the
 * file's hash (`sha256Hex`), the file's details read by the reader page (`describeBook`), `Blob.slice` parts through `sendPart` (the XHR sender with its progress and retry).
 */
export async function uploadBook(
  file: File,
  maxPartBytes: number,
  sendPart: SendPart,
  onProgress?: (percent: number) => void,
): Promise<UploadResponse & { existing?: boolean }> {
  // A part sent again restarts its `loaded` at 0: the percent shown never goes back.
  let shown = 0
  const report = (percent: number) => { if (percent > shown) onProgress?.((shown = percent)) }
  const { bookId, format, found } = await uploadFile(file, maxPartBytes, {
    newId: () => crypto.randomUUID(),
    hash: () => sha256Hex(file),
    describe: () => describeBook(file),
    sendPart: ({ bookId, fileId, index, start, end }) => sendPart(`${API_BASE}${syncApi.partPath(bookId, fileId, index)}`, file.slice(start, end),
      (loaded) => report(((start + loaded) / file.size) * 100)),
    skipped: ({ end }) => report((end / file.size) * 100),
  })
  return found
    ? { userBookId: bookId, jobId: '', status: 'existing', existing: true, hasOriginalPdf: found.currentFile?.format === 'pdf' }
    : { userBookId: bookId, jobId: '', status: 'Processing', hasOriginalPdf: format === 'pdf' }
}
