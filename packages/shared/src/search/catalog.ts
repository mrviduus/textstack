import { authFetch, buildQuery } from '../api/client'

/**
 * The search module's client (#1874): the catalog search and the book card (#1752). The API asks Open Library; only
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

/** A book that other readers have (#1876): friends and readers who show themselves on cards. */
export interface ReaderBook {
  title: string
  author: string | null
  readers: number
  friends: number
}

/** The suggestions while the reader types (#1876): the books of other readers. Empty for a guest. */
export async function suggestReaders(query: string, signal?: AbortSignal): Promise<ReaderBook[]> {
  return (await authFetch<{ items: ReaderBook[] }>(`/me/v2/catalog/suggest/readers${buildQuery({ q: query })}`, { signal })).items
}

/** The suggestions while the reader types (#1876): the first Open Library books, from 3 letters. */
export async function suggestCatalog(query: string, signal?: AbortSignal): Promise<CatalogBook[]> {
  return (await authFetch<{ items: CatalogBook[] }>(`/me/v2/catalog/suggest/catalog${buildQuery({ q: query })}`, { signal })).items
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

