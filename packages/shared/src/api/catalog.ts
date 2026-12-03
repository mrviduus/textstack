import { authFetch, authFetchResponse, buildQuery, jsonBody } from './client'

/**
 * Open Library search, the book card and the reader's "Want to read" list (#1752). The API asks Open Library; only
 * the cover pictures come straight from covers.openlibrary.org. Every session may use them, a guest too.
 */

/** One book of a search: an Open Library work, with its first author. */
export interface CatalogBook {
  workKey: string
  title: string
  author: string | null
  coverId: number | null
  firstPublishYear: number | null
}

export interface CatalogWork extends CatalogBook {
  description: string | null
}

export interface WishlistItem {
  id: string
  workKey: string
  title: string
  author: string | null
  coverId: number | null
  createdAt: string
}

export async function search(query: string): Promise<CatalogBook[]> {
  return (await authFetch<{ items: CatalogBook[] }>(`/me/v2/catalog/search${buildQuery({ q: query })}`)).items
}

export function getWork(workKey: string): Promise<CatalogWork> {
  return authFetch<CatalogWork>(`/me/v2/catalog/works/${encodeURIComponent(workKey)}`)
}

/** A cover picture straight from Open Library. */
export function coverUrl(coverId: number, size: 'S' | 'M' | 'L' = 'M'): string {
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`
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
