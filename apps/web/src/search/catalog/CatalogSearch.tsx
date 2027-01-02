import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { capabilitiesFor, friendsApi, type CatalogBook, type ReaderCount, searchApi } from '@textstack/shared'
import { useAuth } from '../../context/AuthContext'
import { useTranslation } from '../../hooks/useTranslation'
import { CatalogBookLink } from './CatalogBookLink'
import { useWantToRead } from './useWantToRead'

/**
 * Open Library search (#1752): the search box, the results with their reader counts (#1771), and a quick
 * "Want to read" toggle on each row. The words are in the address, so Back from a book card shows the same results.
 */
export function CatalogSearch() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { canUseFriends } = capabilitiesFor(user)
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const [text, setText] = useState(query)
  const [result, setResult] = useState<{ query: string; books?: CatalogBook[]; failed?: boolean } | null>(null)
  const [counts, setCounts] = useState<Map<string, ReaderCount>>(new Map())
  // The quick "Want to read" buttons need the list once. A guest has a list too.
  const want = useWantToRead()

  // One counts call per result list, for an account only. With no answer, the rows show no counts.
  const books = result?.books
  useEffect(() => {
    setCounts(new Map())
    if (!canUseFriends || !books?.length) return
    let live = true
    friendsApi.countReaders(books.slice(0, 50)).then(
      (items) => { if (live) setCounts(new Map(items.map((c) => [c.workKey, c]))) },
      () => {},
    )
    return () => { live = false }
  }, [books, canUseFriends])

  useEffect(() => {
    // Back and Forward change the address: the box and the results follow it.
    setText(query)
    if (!query) { setResult(null); return }
    let live = true
    setResult({ query })
    searchApi.search(query).then(
      (books) => { if (live) setResult({ query, books }) },
      () => { if (live) setResult({ query, failed: true }) },
    )
    return () => { live = false }
  }, [query])

  const readersLine = (c: ReaderCount | undefined) => {
    if (!c?.readers) return null
    const readers = c.readers === 1 ? t('catalog.readers.countOne') : t('catalog.readers.count', { count: c.readers })
    const friends = c.friends === 1 ? t('catalog.readers.friendsOne') : t('catalog.readers.friends', { count: c.friends })
    return (
      <span className="catalog-book__readers">
        <span aria-hidden="true">👥 </span>{c.friends > 0 ? `${friends} · ${readers}` : readers}
      </span>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const words = text.trim()
    if (words) setParams({ q: words })
  }

  return (
    <>
      <form role="search" className="catalog-search" onSubmit={submit}>
        <input
          type="search"
          className="catalog-search__input"
          aria-label={t('catalog.searchLabel')}
          placeholder={t('catalog.searchPlaceholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          enterKeyHint="search"
          autoFocus
        />
        <button type="submit" className="catalog-search__button press-main">{t('catalog.search')}</button>
      </form>
      <p className="catalog-page__source">{t('catalog.source')}</p>
      {result && !result.books && !result.failed && <p className="catalog-page__status">{t('catalog.searching')}</p>}
      {result?.failed && <p className="catalog-page__status" role="alert">{t('catalog.unavailable')}</p>}
      {result?.books?.length === 0 && <p className="catalog-page__status">{t('catalog.noResults', { query: result.query })}</p>}
      {!!result?.books?.length && (
        <ul className="catalog-results">
          {result.books.map((book) => {
            const on = !!want.itemOf(book.workKey)
            return (
              <li key={book.workKey}>
                <CatalogBookLink book={book}>
                  {book.firstPublishYear && <span className="catalog-book__year"> {book.firstPublishYear}</span>}
                  {readersLine(counts.get(book.workKey))}
                </CatalogBookLink>
                <button
                  type="button"
                  className={`catalog-book__want${on ? ' catalog-book__want--on' : ''}`}
                  aria-label={t('catalog.wantToReadTitle', { title: book.title })}
                  aria-pressed={on}
                  disabled={want.busy === book.workKey}
                  onClick={() => void want.toggle(book)}
                >
                  <span aria-hidden="true">{on ? '✓' : '♡'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
