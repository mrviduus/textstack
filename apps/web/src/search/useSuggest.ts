import { useEffect, useState } from 'react'
import { capabilitiesFor, searchApi, type CatalogBook, type ReaderBook } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useDebounce } from '../hooks/useDebounce'

/** A pause in typing that asks for suggestions. */
export const SUGGEST_DELAY_MS = 250
/** Shorter words match too much. Open Library asks from 3 letters (the server's rule too). */
const MIN_READERS = 2
const MIN_CATALOG = 3

/**
 * The suggestions while the reader types (#1876): the books of other readers, and the first Open Library books. The
 * two groups come apart: the database answers first, Open Library later. A new word cancels the old requests. No
 * session (the Android app before its first search): no suggestions; Enter still searches. null: not asked, or failed.
 */
export function useSuggest(words: string): { readers: ReaderBook[] | null; catalog: CatalogBook[] | null } {
  const { user } = useAuth()
  const typed = words.trim()
  const debounced = useDebounce(typed, SUGGEST_DELAY_MS)
  // Fewer letters than a group needs (a cleared field) clear it at once: an old answer never shows under new words.
  const query = typed.length < MIN_READERS ? '' : debounced
  const [readers, setReaders] = useState<ReaderBook[] | null>(null)
  const [catalog, setCatalog] = useState<CatalogBook[] | null>(null)
  // Only an account has friends and shows on cards; a guest gets the Open Library group only.
  const account = capabilitiesFor(user ?? null).canUseFriends

  useEffect(() => {
    const stop = new AbortController()
    // A group stays on the screen until its new answer comes (no flicker while the reader types). Too few letters,
    // no session or a failure leave the group out: the search field still works without it.
    if (user && account && query.length >= MIN_READERS)
      searchApi.suggestReaders(query, stop.signal).then((r) => { if (!stop.signal.aborted) setReaders(r) }, () => { if (!stop.signal.aborted) setReaders(null) })
    else setReaders(null)
    if (user && query.length >= MIN_CATALOG)
      searchApi.suggestCatalog(query, stop.signal).then((r) => { if (!stop.signal.aborted) setCatalog(r) }, () => { if (!stop.signal.aborted) setCatalog(null) })
    else setCatalog(null)
    return () => stop.abort()
  }, [query, user, account])

  return { readers, catalog }
}
