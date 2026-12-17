/**
 * One library, two storage shapes.
 *
 * A user's books arrive from two endpoints — catalog editions they bookmarked
 * (`UserLibraryItem`, progress held separately in `ReadingProgress`) and files
 * they uploaded (`UserBookDto`, progress carried inline). That split is a
 * storage and ownership detail; to the reader they are simply their books.
 *
 * Mobile used to render them as two lists behind two tabs labelled "Saved" and
 * "Uploads" — table names, surfaced as navigation. This module tags each record
 * with its `kind` and exposes accessors, so a single list can interleave both
 * and every screen asks the same questions of both.
 *
 * Pure and I/O-free. The mobile hooks own persistence; this owns the semantics.
 */

import { storedBookPercent } from '../reader/bookProgress'
import type { UserLibraryItem, UserBookDto, ReadingProgressDto } from '../types/api'

/** Generic so a client can keep its own (wider) row types through filter/sort —
 *  web's `LibraryItem`/`UserBook` carry fields the cards read. */
export type LibraryEntry<
  I extends UserLibraryItem = UserLibraryItem,
  B extends UserBookDto = UserBookDto,
> =
  | { kind: 'saved'; item: I }
  | { kind: 'upload'; book: B }

/** Where a book came from. Used as a filter, never as navigation. */
export type LibraryEntrySource = 'all' | 'uploads' | 'catalog'

/** Where the reader is with a book. */
export type LibraryEntryStatus = 'all' | 'reading' | 'finished' | 'notStarted' | 'failed'

export type LibraryEntrySort = 'recent' | 'added' | 'title' | 'author' | 'progress'

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function timeOf(s: string | null | undefined): number {
  if (!s) return 0
  const t = Date.parse(s)
  return Number.isFinite(t) ? t : 0
}

function isReady(status: string): boolean {
  const v = status.toLowerCase()
  return v === 'ready' || v === 'completed'
}

// --- accessors -------------------------------------------------------------

/** Stable list key. Prefixed because an edition id and a user-book id could
 *  otherwise collide in a merged list. */
export function entryKey(e: LibraryEntry): string {
  return e.kind === 'saved' ? `saved:${e.item.editionId}` : `upload:${e.book.id}`
}

export function entryTitle(e: LibraryEntry): string {
  return (e.kind === 'saved' ? e.item.title : e.book.title) || ''
}

export function entryAuthor(e: LibraryEntry): string {
  return (e.kind === 'saved' ? e.item.author : e.book.author) || ''
}

export function entryCoverPath(e: LibraryEntry): string | null {
  return e.kind === 'saved' ? e.item.coverPath : e.book.coverPath
}

export function entryCreatedAt(e: LibraryEntry): string {
  return e.kind === 'saved' ? e.item.createdAt : e.book.createdAt
}

/**
 * The stored percentage, or null when the book has none.
 *
 * Catalog progress lives in a separate map; upload progress is inline. Both go
 * through `storedBookPercent`, so there is one reader of this number in the
 * codebase rather than one per screen — which is how the detail page came to
 * show 0% for a book this row showed at 14%.
 */
export function entryProgressOrNull(
  e: LibraryEntry,
  progressMap: Record<string, ReadingProgressDto>,
): number | null {
  return storedBookPercent(e.kind === 'saved' ? progressMap[e.item.editionId] : { percent: e.book.progressPercent })
}

/**
 * 0..1, with unknown collapsed to 0.
 *
 * Sorting and filtering need a number — `null` cannot be compared or bucketed —
 * so the collapse happens here, once, explicitly. UI that can say "—" should use
 * `entryProgressOrNull` instead; this one deliberately cannot tell the two apart
 * and must not be used to render a percentage.
 */
export function entryProgress(
  e: LibraryEntry,
  progressMap: Record<string, ReadingProgressDto>,
): number {
  return entryProgressOrNull(e, progressMap) ?? 0
}

/** Last activity, falling back to when the book entered the library so a
 *  never-opened book still sorts sensibly instead of sinking to the bottom.
 *  `openedAt`: this device's own opens of uploads (book id → ms), never sent:
 *  a reopen without a page turn writes nothing, yet is the latest activity. */
export function entryUpdatedAt(
  e: LibraryEntry,
  progressMap: Record<string, ReadingProgressDto>,
  openedAt: Record<string, number> = {},
): number {
  if (e.kind === 'saved') {
    return timeOf(progressMap[e.item.editionId]?.updatedAt) || timeOf(e.item.createdAt)
  }
  return Math.max(timeOf(e.book.progressUpdatedAt) || timeOf(e.book.createdAt), openedAt[e.book.id] ?? 0)
}

/** Where each client keeps its device's opened marks (JSON: book id → ms): web localStorage, mobile AsyncStorage. */
export const OPENED_AT_KEY = 'v2.openedAt'

/** The stored opened marks; anything malformed reads as none. */
export function parseOpenedAt(json: string | null): Record<string, number> {
  try {
    const o: unknown = JSON.parse(json ?? '{}')
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
    return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)))
  } catch {
    return {}
  }
}

/** Marks kept: the most recent opens; an older one only ever ranked a book read long ago. */
export const MAX_OPENED_MARKS = 200

/**
 * The stored marks with `bookId` opened at `now`, as JSON to store: the newest `MAX_OPENED_MARKS`. `now` on the
 * server's clock (#1385): the marks rank beside the server's `progressUpdatedAt`, so a skewed device clock never misorders.
 */
export function withOpened(json: string | null, bookId: string, now: number): string {
  const marks = Object.entries({ ...parseOpenedAt(json), [bookId]: now })
  return JSON.stringify(Object.fromEntries(marks.sort((a, b) => b[1] - a[1]).slice(0, MAX_OPENED_MARKS)))
}

/** True while an upload is still being parsed, or failed. Catalog books are
 *  never in this state — they were parsed long before the user saw them. */
export function entryNeedsAttention(e: LibraryEntry): boolean {
  return e.kind === 'upload' && !isReady(e.book.status)
}

// --- building, filtering, counting ------------------------------------------

export function buildLibraryEntries<I extends UserLibraryItem, B extends UserBookDto>(
  library: I[],
  userBooks: B[],
  source: LibraryEntrySource = 'all',
): LibraryEntry<I, B>[] {
  const entries: LibraryEntry<I, B>[] = []
  if (source === 'all' || source === 'catalog') {
    for (const item of library) entries.push({ kind: 'saved', item })
  }
  if (source === 'all' || source === 'uploads') {
    for (const book of userBooks) entries.push({ kind: 'upload', book })
  }
  return entries
}

export function matchesStatus(
  e: LibraryEntry,
  status: LibraryEntryStatus,
  progressMap: Record<string, ReadingProgressDto>,
): boolean {
  if (status === 'all') return true

  if (e.kind === 'upload') {
    if (status === 'failed') return e.book.status.toLowerCase() === 'failed'
    if (!isReady(e.book.status)) return false
    const p = e.book.progressPercent ?? 0
    switch (status) {
      // Finished = the server's completion: the end of the main text reached (#1266), or marked by hand.
      case 'reading': return !e.book.completedAt && p > 0
      case 'finished': return e.book.completedAt != null
      case 'notStarted': return !e.book.completedAt && p === 0
    }
    return false
  }

  // A catalog book cannot fail — nothing about it is processed for this user.
  if (status === 'failed') return false
  const p = entryProgress(e, progressMap)
  const finished = progressMap[e.item.editionId]?.completedAt != null
  switch (status) {
    case 'reading': return !finished && p > 0
    case 'finished': return finished
    case 'notStarted': return !finished && p === 0
  }
  return false
}

export function filterEntries<E extends LibraryEntry>(
  entries: E[],
  status: LibraryEntryStatus,
  progressMap: Record<string, ReadingProgressDto>,
): E[] {
  if (status === 'all') return entries
  return entries.filter(e => matchesStatus(e, status, progressMap))
}

export function countEntries(
  entries: LibraryEntry[],
  progressMap: Record<string, ReadingProgressDto>,
): Record<LibraryEntryStatus, number> {
  const counts: Record<LibraryEntryStatus, number> = {
    all: entries.length, reading: 0, finished: 0, notStarted: 0, failed: 0,
  }
  for (const e of entries) {
    if (matchesStatus(e, 'reading', progressMap)) counts.reading++
    if (matchesStatus(e, 'finished', progressMap)) counts.finished++
    if (matchesStatus(e, 'notStarted', progressMap)) counts.notStarted++
    if (matchesStatus(e, 'failed', progressMap)) counts.failed++
  }
  return counts
}

// --- sorting ----------------------------------------------------------------

/**
 * Sorted copy. Books needing attention (still processing, or failed) are
 * pinned to the top regardless of the chosen key — a failed upload the reader
 * cannot see is a failed upload they never retry.
 */
export function sortEntries<E extends LibraryEntry>(
  entries: E[],
  sort: LibraryEntrySort,
  progressMap: Record<string, ReadingProgressDto>,
  openedAt: Record<string, number> = {},
): E[] {
  const rank = (e: LibraryEntry) => (entryNeedsAttention(e) ? 0 : 1)

  return [...entries].sort((a, b) => {
    const ra = rank(a)
    const rb = rank(b)
    if (ra !== rb) return ra - rb

    switch (sort) {
      case 'title':
        return collator.compare(entryTitle(a), entryTitle(b))
      case 'author': {
        const aa = entryAuthor(a)
        const ab = entryAuthor(b)
        // Unknown authors sort last rather than clustering under "".
        if (!aa && !ab) return 0
        if (!aa) return 1
        if (!ab) return -1
        return collator.compare(aa, ab)
      }
      case 'added':
        return timeOf(entryCreatedAt(b)) - timeOf(entryCreatedAt(a))
      case 'progress':
        return entryProgress(b, progressMap) - entryProgress(a, progressMap)
      case 'recent':
      default:
        return entryUpdatedAt(b, progressMap, openedAt) - entryUpdatedAt(a, progressMap, openedAt)
    }
  })
}

/**
 * #1952: the book the reader reads now, for the top of the library: of the books started and not finished, the one
 * with the latest activity (`entryUpdatedAt`). Null when no book is started.
 */
export function resumeBook<B extends UserBookDto>(books: B[], openedAt: Record<string, number> = {}): B | null {
  let best: B | null = null
  let bestAt = -1
  for (const book of books) {
    const started = (book.progressPercent ?? 0) > 0 || !!book.progressChapterSlug
    if (!isReady(book.status) || book.completedAt || !started) continue
    const at = entryUpdatedAt({ kind: 'upload', book }, {}, openedAt)
    if (at > bestAt) { best = book; bestAt = at }
  }
  return best
}
