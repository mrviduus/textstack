/**
 * The user-book API (#1121): the session epoch guard, the library cache, mark read / unread. The app
 * keeps its DTO mapping and gives the caches and the epoch.
 */
import * as syncApi from './sync'
import { ApiError } from './client'
import type { Book, FileChapters, Locator } from './sync'
import { storable } from '../reader/textAnchor'

/** 'dropped': the store was reset meanwhile, the caller shows no change. */
export type MarkOutcome = 'done' | 'dropped'

export interface BooksPlatform {
  /** The last library pull, by book id: a book's current file. */
  books: Map<string, Book>
  /** A file's chapters, once its extraction succeeded (they never change after). */
  chapters: Map<string, FileChapters>
  /** The app's store epoch, bumped when its caches are emptied (sign-out, another account). */
  epoch: () => number
}

/** The guard of a session (#1151, #1155), over the app's store epoch. The Android library sync has its own. */
export function createEpochGuard(epoch: () => number) {
  /** Taken at a call's start: whether the store was reset since (signed out, another account). */
  function resetSince(): () => boolean {
    const started = epoch()
    return () => epoch() !== started
  }

  /**
   * `work`'s answer, or null when the store was reset while it ran: nothing of the previous account's
   * lands in the next one's store (#1151, #1155). A failure that outlived the reset is the previous
   * account's too: null, not thrown, so no 409 handling writes it back. `keep` writes the answer away
   * in the same tick as the check, so no reset lands between the two. `reset` is taken when the
   * caller started, when awaits before `work` belong to the same call.
   */
  async function whileCurrent<T>(work: Promise<T>, keep?: (value: T) => unknown, reset = resetSince()): Promise<T | null> {
    try {
      const value = await work
      if (reset()) return null
      await keep?.(value)
      return value
    } catch (e) {
      if (!reset()) throw e
      return null
    }
  }

  return { resetSince, whileCurrent }
}

export function createBooks({ books, chapters, epoch }: BooksPlatform) {
  const { resetSince, whileCurrent } = createEpochGuard(epoch)

  /** The pull reports whether it was kept by its answer: a kept pull's items array is in here, a
   *  dropped pull answers a fresh `[]`. */
  const keptAnswers = new WeakSet<Book[]>()

  /** The library feed, whole; the books are kept only when no reset landed while it was pulled. */
  async function pullBooks(): Promise<Book[]> {
    const feed = await whileCurrent(syncApi.pullFeed<Book>('library'), ({ items }) => {
      books.clear()
      for (const b of items) books.set(b.id, b)
      keptAnswers.add(items)
    })
    return feed?.items ?? []
  }

  /**
   * A live book of the user's, from the last pull or a fresh one; 404 only when a completed pull
   * lacks it. A pull a store reset dropped proves nothing (#1174: clients remember a 404 as
   * "deleted"), so that is a retryable 503.
   */
  async function liveBook(id: string): Promise<Book> {
    let b = books.get(id)
    if (!b) {
      if (!keptAnswers.has(await pullBooks())) throw new ApiError(503, 'Library pull interrupted, retry')
      b = books.get(id)
    }
    if (!b || b.removedAt) throw new ApiError(404, 'Book not found')
    return b
  }

  /** The current file's table of contents (empty with no file, or until a reader syncs it; only a non-empty one is cached). */
  async function bookChapters(b: Book): Promise<FileChapters> {
    const file = b.currentFile
    if (!file) return { items: [] }
    const cached = chapters.get(file.id)
    if (cached) return cached
    const toc = await whileCurrent(syncApi.getChapters(b.id, file.id), (t) => t.items.length > 0 && chapters.set(file.id, t))
    return toc ?? { items: [] }
  }

  async function removeBook(id: string): Promise<void> {
    await syncApi.removeBook(id)
    syncApi.forgetPulls()
    const file = books.get(id)?.currentFile
    if (file) chapters.delete(file.id)
    books.delete(id)
  }

  /** The original PDF, Range-capable; '' until the book is known (the reader loads it first). */
  function originalFileUrl(id: string): string {
    const file = books.get(id)?.currentFile
    return file ? syncApi.contentUrl(id, file.id) : ''
  }

  /**
   * Mark read on V2: the state as it stands (or the book's start), with `completedAt`. The start names no chapter
   * (ADR-033: a chapter key needs the file's synced TOC): page 1 of a PDF, else a bare CFI resumed by fraction.
   */
  async function completeBook(bookId: string): Promise<MarkOutcome> {
    const reset = resetSince()
    const b = await liveBook(bookId)
    const state = await syncApi.getReadingState(bookId)
    const sameFile = state && state.fileId === b.currentFile?.id
    // Signed out meanwhile: no write under the next account, and no 'nothing to mark' from its empty store.
    if (reset()) return 'dropped'
    if (!b.currentFile) throw new ApiError(409, 'Nothing to mark read yet')
    const start: Locator = b.currentFile.format === 'pdf'
      ? { version: 1, scheme: 'pdf-page', value: { page: 1 } }
      : { version: 1, scheme: 'epub-cfi', value: 'epubcfi(/6/2)' }
    const currentLocator = sameFile ? state.currentLocator : start
    const now = new Date().toISOString()
    const written = await whileCurrent(syncApi.putReadingState(bookId, {
      expectedRevision: sameFile ? state.revision : null,
      fileId: b.currentFile.id,
      currentLocator,
      bookFraction: sameFile ? state.bookFraction : 0,
      completedAt: now,
      clientRecordedAt: now,
    }), syncApi.forgetPulls, reset)
    return written ? 'done' : 'dropped'
  }

  /** Mark unread on V2: a reset clears completion and the frontier, the place stays (PDD rule 5). */
  async function uncompleteBook(bookId: string): Promise<MarkOutcome> {
    const reset = resetSince()
    const state = await syncApi.getReadingState(bookId)
    if (reset()) return 'dropped'
    if (!state) return 'done'
    return (await whileCurrent(syncApi.resetReadingState(bookId, state.revision), syncApi.forgetPulls, reset)) ? 'done' : 'dropped'
  }

  /**
   * #1917: the reader's own description of the book ('' clears it); the book as saved, kept in the store. A revision
   * another device wrote first: once more on the server's revision (the reader's words win).
   */
  async function setDescription(bookId: string, text: string): Promise<Book> {
    // A textarea's words, made storable as the upload's are (#1909).
    const description = storable(text).trim() || null
    const reset = resetSince()
    const patch = (revision: number) => syncApi.patchBook(bookId, { expectedRevision: revision, description })
    let saved: Book
    try {
      saved = await patch((await liveBook(bookId)).revision)
    } catch (e) {
      const err = syncApi.syncErrorOf(e)
      if (err?.code !== 'stale_revision' || typeof err.revision !== 'number') throw e
      saved = await patch(err.revision)
    }
    // Signed out meanwhile: the next account's store never takes this one's book.
    if (!reset()) books.set(saved.id, saved)
    return saved
  }

  return {
    resetSince, whileCurrent, pullBooks, liveBook, bookChapters, removeBook, originalFileUrl,
    completeBook, uncompleteBook, setDescription,
  }
}
