import { authFetch, authFetchResponse, jsonBody } from './client'
import type { CatalogBook } from '../search/catalog'

/**
 * The reader's "Want to read" list (#1752). Every session may use it, a guest too. The catalog search and the book
 * card are the search module's (`../search`, `searchApi`).
 */

export interface WishlistItem {
  id: string
  workKey: string
  title: string
  author: string | null
  coverId: number | null
  createdAt: string
}

export async function listWishlist(): Promise<WishlistItem[]> {
  return (await authFetch<{ items: WishlistItem[] }>('/me/v2/wishlist')).items
}

/** The id is the caller's, so a retry is the same item. The answer is the stored item: the reader's first one for the same work. */
export function addToWishlist(book: CatalogBook, id: string = crypto.randomUUID()): Promise<WishlistItem> {
  const { workKey, title, author, coverId } = book
  return authFetch<WishlistItem>(`/me/v2/wishlist/${id}`, jsonBody('PUT', { workKey, title, author, coverId }))
}

export async function removeFromWishlist(id: string): Promise<void> {
  await authFetchResponse(`/me/v2/wishlist/${id}`, { method: 'DELETE' })
}
