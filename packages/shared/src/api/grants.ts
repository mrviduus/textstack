import { authFetch, authFetchResponse } from './client'
import { NO_NAME } from './friends'

/**
 * Let a friend read my book (#1763). Account only: the API refuses a guest with 403. A grant gives the friend a book
 * row of their own that reads the owner's file. At most 50 friends per book (409 `grant_limit`).
 */

/** What a grant opens (ADR-036 section 5): the book only, or the owner's highlights, notes and flashcards too. */
export type GrantMode = 'book' | 'together'

/** A friend of the owner, and whether they can read this book now. `mode`: null without a grant. */
export interface BookGrant {
  userId: string
  name: string
  avatarUrl: string | null
  canRead: boolean
  mode: GrantMode | null
}

/** Another reader of the same shared book, and their place in it (0..1, null before the first read). */
export interface Companion {
  userId: string
  name: string
  avatarUrl: string | null
  fraction: number | null
}

/** The most friends that can read one book. */
export const GRANT_LIMIT = 50

/**
 * The library row's "From {name}" (#1763): the owner of a book a friend lets this reader read, with the name
 * fallback; null for the reader's own book. Web and Android map a book through it.
 */
export function sharedByOf(book: { sharedBy?: { userId: string; name: string | null } | null }): { userId: string; name: string } | null {
  return book.sharedBy ? { userId: book.sharedBy.userId, name: book.sharedBy.name ?? NO_NAME } : null
}

const bookPath = (bookId: string) => `/me/v2/books/${encodeURIComponent(bookId)}`

/** Every friend of the caller, each with `canRead` for this book. */
export async function listGrants(bookId: string): Promise<BookGrant[]> {
  const { items } = await authFetch<{ items: BookGrant[] }>(`${bookPath(bookId)}/grants`)
  return items.map((g) => ({ ...g, name: g.name ?? NO_NAME }))
}

/** Idempotent: a live grant answers 200, and takes the new mode in place. */
export async function grant(bookId: string, friendUserId: string, mode: GrantMode): Promise<void> {
  await authFetchResponse(`${bookPath(bookId)}/grants/${encodeURIComponent(friendUserId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  })
}

/** Idempotent: no live grant answers 204 too. */
export async function revoke(bookId: string, friendUserId: string): Promise<void> {
  await authFetchResponse(`${bookPath(bookId)}/grants/${encodeURIComponent(friendUserId)}`, { method: 'DELETE' })
}

/** The other readers of a shared book. Empty for a book nobody shares. */
export async function listCompanions(bookId: string): Promise<Companion[]> {
  const { items } = await authFetch<{ items: Companion[] }>(`${bookPath(bookId)}/companions`)
  return items.map((c) => ({ ...c, name: c.name ?? NO_NAME }))
}

/** The owner's materials of a shared book (ADR-036 section 5), as the friend reads them. */
export interface SharedMaterials {
  /** `cfi`: where the text is in the book; null for a highlight with no place yet (it is not drawn in the text). */
  highlights: { id: string; selectedText: string; noteText: string | null; color: string; cfi: string | null; createdAt: string }[]
  /** `source`: `reader` (the owner's own note) or `mcp` (an insight of the assistant). No `chapterKey`: the whole book. */
  notes: { id: string; chapterKey: string | null; text: string; source: string; createdAt: string }[]
  flashcards: { id: string; chapterKey: string | null; question: string; answer: string; createdAt: string }[]
}

/** 404 unless the owner opened them to this reader. Never store the answer on the device: the owner can close it. */
export const getSharedMaterials = (bookId: string): Promise<SharedMaterials> => authFetch(`${bookPath(bookId)}/shared-materials`)
