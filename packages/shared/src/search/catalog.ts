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

