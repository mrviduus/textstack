import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  OPENED_AT_KEY, buildLibraryEntries, matchesQuery, onShelf, parseOpenedAt, sortEntries,
  type LibraryEntrySort, type ReadingProgressDto, type WishlistItem,
} from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { readItem } from '../lib/safeLocalStorage'
import type { UserBook } from '../api/userBooks'

/** The library is uploads only: no saved catalog books, no catalog progress (the entry helpers are shared). */
export const NO_SAVED: never[] = []
export const NO_PROGRESS: Record<string, ReadingProgressDto> = {}

/**
 * The one search field of the library (#1770): with free words, the library shows the matches of all tabs, then
 * a row that searches Open Library. `query` is the text as typed; `debouncedQuery` filters. `onSearching` runs
 * when the results show. `shelf` (#2002) keeps only the reader's books on that shelf.
 */
export function useLibraryFind({ query, debouncedQuery, shelf, userBooks, wishlist, sort, onSearching }: {
  query: string
  debouncedQuery: string
  shelf: string | null
  userBooks: UserBook[]
  wishlist: WishlistItem[]
  sort: LibraryEntrySort
  onSearching: () => void
}) {
  const { ensureSession } = useAuth()
  const { getLocalizedPath } = useLanguage()
  const navigate = useNavigate()

  // The words as typed, for Open Library.
  const catalogWords = query.replace(/\s+/g, ' ').trim()
  const [catalogFailed, setCatalogFailed] = useState(false)
  const catalogBusy = useRef(false)
  const searchCatalog = async () => {
    // A second Enter while the first one runs does nothing.
    if (!catalogWords || catalogBusy.current) return
    catalogBusy.current = true
    try {
      // The catalog asks the API: start a guest session first, as an upload does (Android with no session).
      if (!(await ensureSession())) { setCatalogFailed(true); return }
      navigate(getLocalizedPath(`/catalog?q=${encodeURIComponent(catalogWords)}`))
    } finally {
      catalogBusy.current = false
    }
  }

  // Only words open the results; a shelf alone keeps the normal, filtered library.
  // The typed text chooses the view, not the debounced one: when the reader clears the field, the normal list is
  // back at once, and a row that the reader taps is not mounted again 150 ms later. Only the filter is debounced.
  const searching = catalogWords !== ''
  // The matches of all tabs, filtered by the debounced text and sorted once per change. Before the first debounce
  // the text has no words: no match yet, not every book.
  const debouncedWords = debouncedQuery.trim() !== ''
  const { foundBooks, foundWanted } = useMemo(() => {
    if (!debouncedWords) return { foundBooks: [], foundWanted: [] }
    const matches = (b: { title: string; author?: string | null; tags?: string[] | null }) => matchesQuery(b, debouncedQuery)
    const books = sortEntries(buildLibraryEntries(NO_SAVED, userBooks, 'uploads'), sort, NO_PROGRESS, parseOpenedAt(readItem(OPENED_AT_KEY)))
      .flatMap((c) => (c.kind === 'upload' && onShelf(c.book, shelf) && matches(c.book) ? [c.book] : []))
    return { foundBooks: books, foundWanted: wishlist.filter((w) => matches({ title: w.title, author: w.author, tags: [] })) }
  }, [debouncedWords, debouncedQuery, shelf, userBooks, wishlist, sort])

  // The results hide the list: leave selection mode, so Cmd+A never selects books the reader cannot see.
  useEffect(() => { if (searching) onSearching() }, [searching, onSearching])

  return {
    catalogWords, searching, foundBooks, foundWanted,
    searchCatalog: () => void searchCatalog(),
    catalogFailed, clearCatalogFailed: () => setCatalogFailed(false),
  }
}
