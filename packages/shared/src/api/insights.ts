import type { ChapterReviewDto } from '../types/api'
import { listInsights, saveNote, deleteInsight } from './sync'

/**
 * Insights — the conclusions an outside assistant wrote back into a book over MCP.
 *
 * TextStack does not host the conversation. The reasoning happens in Claude or
 * ChatGPT, where the reader already has their profile and their history; what
 * comes home is the result, hung on the book's spine. `chapterSlug` names the
 * chapter it is about, or is null for the whole book — that null one is the
 * book summary's overview.
 *
 * The server resolves each slug to its chapter number and title at read time and
 * returns them in reading order, so a client renders the list as it comes.
 */
export interface BookInsight {
  id: string
  editionId: string | null
  userBookId: string | null
  chapterSlug: string | null
  /** Null for a book-level insight, and for a slug that no longer resolves after a re-ingest. */
  chapterNumber: number | null
  chapterTitle: string | null
  /** Markdown. */
  text: string
  /** What was being worked out. This is what makes an insight worth returning to. */
  question: string | null
  source: string
  createdAt: string
  updatedAt: string
  /** The structured chapter review when this insight is one (ADR-016); `text` then holds its Markdown. */
  review?: ChapterReviewDto | null
}

export { saveNote, deleteInsight }

/** Everything already worked out about one book, and the reader's own notes (#1959). */
/** `fresh`: after a write (#1959), never the answer of a request sent before it. */
export function getBookInsights(bookId: string, fresh = false): Promise<BookInsight[]> {
  const load = async () => (await listInsights(bookId)).map(({ bookId, chapterKey, ...rest }) => ({
    ...rest, editionId: null, userBookId: bookId, chapterSlug: chapterKey,
  }))
  return fresh ? load() : inFlight(bookId, load)
}

// One request per book at a time — the book screen and BookInsightsSection both ask on mount.
// In-flight only (cleared on settle), so nothing is ever served stale.
const pending = new Map<string, Promise<BookInsight[]>>()
function inFlight(key: string, load: () => Promise<BookInsight[]>): Promise<BookInsight[]> {
  let p = pending.get(key)
  if (!p) {
    p = load().finally(() => pending.delete(key))
    pending.set(key, p)
  }
  return p
}
