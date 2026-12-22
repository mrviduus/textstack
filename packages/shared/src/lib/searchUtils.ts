export function normalizeForSearch(s: string | null | undefined): string {
  if (!s) return ''
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export interface SearchableBook {
  title?: string | null
  author?: string | null
  tags?: string[] | null
}

/** A shelf is a book tag (#1951). The match is exact and ignores case: "Software Engineering" is one shelf (#2002). */
export function onShelf(book: SearchableBook, shelf: string | null | undefined): boolean {
  if (!shelf) return true
  const wanted = shelf.toLowerCase()
  return (book.tags ?? []).some((t) => t.toLowerCase() === wanted)
}

/** Every word of the query is in the title or the author. An empty query matches every book. */
export function matchesQuery(book: SearchableBook, query: string): boolean {
  const text = (query || '').trim()
  if (!text) return true
  const haystack = `${normalizeForSearch(book.title)} ${normalizeForSearch(book.author)}`
  return text.split(/\s+/).every((term) => haystack.includes(normalizeForSearch(term)))
}
