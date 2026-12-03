import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDebounce } from './useDebounce'

/** The text of the library's search field, kept in the address (`?q=`). The filter reads the debounced text. */
export function useLibrarySearch() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [query, setQueryState] = useState<string>(() => searchParams.get('q') ?? '')
  const debouncedQuery = useDebounce(query, 150)

  // The last q this hook wrote to the URL. The router applies a write a little later, so an echo of our own
  // write must not count as an external change: else clearing the field just after typing brings the text back.
  const written = useRef(searchParams.get('q') ?? '')

  useEffect(() => {
    written.current = debouncedQuery
    setSearchParams(prev => {
      const sp = new URLSearchParams(prev)
      if (debouncedQuery) sp.set('q', debouncedQuery)
      else sp.delete('q')
      return sp
    }, { replace: true })
  }, [debouncedQuery, setSearchParams])

  // sync FROM url when it changes externally (e.g. tag pill click)
  const urlQ = searchParams.get('q') ?? ''
  useEffect(() => {
    if (urlQ !== written.current && urlQ !== query) setQueryState(urlQ)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ])

  const setQuery = useCallback((next: string) => { setQueryState(next) }, [])

  return { query, debouncedQuery, setQuery }
}
