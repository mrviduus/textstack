import { authFetchResponse, getApiConfig, publicFetch } from './client'
import { NO_NAME } from './friends'

/**
 * Public profiles (ADR-041): a reader publishes one book at a time, and anyone with the link sees the reader's name,
 * photo and published books. A profile with no published book is a 404, as a reader who does not exist.
 */
export interface PublishedBook {
  bookId: string
  title: string
  author: string | null
  /** The version of the cover; null: no cover. */
  coverVersion: string | null
}

export interface PublicProfile {
  userId: string
  name: string
  avatarUrl: string | null
  books: PublishedBook[]
}

const profile = (userId: string) => `/profiles/${encodeURIComponent(userId)}`
const publication = (bookId: string) => `/me/v2/books/${encodeURIComponent(bookId)}/publication`

/** No sign-in is needed. */
export async function getProfile(userId: string): Promise<PublicProfile> {
  const p = await publicFetch<Omit<PublicProfile, 'name'> & { name: string | null }>(profile(userId))
  return { ...p, name: p.name || NO_NAME }
}

export const publishedCoverUrl = (userId: string, b: Pick<PublishedBook, 'bookId' | 'coverVersion'>): string | null =>
  b.coverVersion
    ? `${getApiConfig().baseUrl}${profile(userId)}/books/${encodeURIComponent(b.bookId)}/cover?v=${encodeURIComponent(b.coverVersion)}`
    : null

/** Account only. 404: the server does not have this book, or it is a friend's. Idempotent. */
export async function publish(bookId: string): Promise<void> {
  await authFetchResponse(publication(bookId), { method: 'PUT' })
}

/** Takes the book back. Idempotent. */
export async function unpublish(bookId: string): Promise<void> {
  await authFetchResponse(publication(bookId), { method: 'DELETE' })
}
