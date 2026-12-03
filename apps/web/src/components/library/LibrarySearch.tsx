import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { FINISHED_THRESHOLD, type WishlistItem } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { LocalizedLink } from '../LocalizedLink'
import type { UserBook } from '../../api/userBooks'
import { UploadBookListItem } from './UploadBookListItem'

export interface LibrarySearchHandle {
  focus: () => void
}

interface Props {
  value: string
  onChange: (next: string) => void
  contentSearch?: boolean
  onToggleContentSearch?: (next: boolean) => void
  /** Enter: search Open Library for the words. */
  onSubmit?: () => void
}

export const LibrarySearch = forwardRef<LibrarySearchHandle, Props>(function LibrarySearch(
  { value, onChange, contentSearch, onToggleContentSearch, onSubmit }, ref
) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
  }))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="library-search-row">
      <form
        role="search"
        className="library-search"
        onSubmit={e => { e.preventDefault(); if (value.trim()) onSubmit?.() }}
      >
        <span className="material-icons-outlined library-search__icon" aria-hidden="true">search</span>
        <input
          ref={inputRef}
          type="search"
          className="library-search__input"
          placeholder={t('library.search.placeholder')}
          value={value}
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onChange('')
              inputRef.current?.focus()
            }
          }}
          enterKeyHint="search"
          aria-label={t('library.search.label')}
        />
        {value && (
          <button
            type="button"
            className="library-search__clear"
            onClick={() => { onChange(''); inputRef.current?.focus() }}
            aria-label={t('library.search.clear')}
          >
            <span className="material-icons-outlined">close</span>
          </button>
        )}
      </form>
      {onToggleContentSearch && (
        <label className="library-search__content-toggle">
          <input
            type="checkbox"
            checked={!!contentSearch}
            onChange={e => onToggleContentSearch(e.target.checked)}
          />
          <span>{t('library.search.contentToggle')}</span>
        </label>
      )}
    </div>
  )
})

/**
 * The chip of a book in the results: the same rules as the status tabs (shared `matchesStatus`). A book that is
 * not ready gets none: its row says why.
 */
function bookChip(book: UserBook, t: (key: string) => string): string | undefined {
  if (book.status !== 'Ready') return undefined
  const p = book.progressPercent ?? 0
  if (book.completedAt || p >= FINISHED_THRESHOLD) return t('library.status.finished')
  if (p > 0) return `${t('library.status.reading')} ${Math.round(p * 100)}%`
  return t('library.status.notStarted')
}

/**
 * The results of the one search field (#1770): the reader's own books that match, then a row that searches
 * Open Library. The group "In your library" is hidden when nothing matches.
 */
export function LibrarySearchResults({ words, books, wanted, language, onSearchCatalog, onBookChange }: {
  /** The text of the field, with no `tag:` filters: the words for Open Library. */
  words: string
  books: UserBook[]
  wanted: WishlistItem[]
  language: string
  onSearchCatalog: () => void
  /** A row's menu changed or deleted the book. */
  onBookChange: () => void
}) {
  const { t } = useTranslation()
  const count = books.length + wanted.length
  return (
    <section className="library-search-results">
      {count > 0 && (
        <>
          <h2 className="library-search-results__title">{t('library.search.inLibrary', { count })}</h2>
          {/* The normal library rows: Options, Continue and the rules of a book that is not ready stay. */}
          <div className="library-list">
            {books.map((book) => (
              <UploadBookListItem
                key={book.id}
                book={book}
                language={language}
                highlighted={false}
                onChange={onBookChange}
                chip={bookChip(book, t)}
                t={t}
              />
            ))}
          </div>
          <ul className="library-search-results__list">
            {wanted.map((item) => (
              <li key={item.id} className="library-search-results__book">
                <LocalizedLink to={`/catalog/works/${item.workKey}`} className="library-search-results__name">{item.title}</LocalizedLink>
                {item.author && <span className="library-search-results__author">{item.author}</span>}
                <span className="library-search-results__chip">{t('library.status.wantToRead')}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {words && (
        <button type="button" className="library-search-results__catalog" onClick={onSearchCatalog}>
          <span className="material-icons-outlined" aria-hidden="true">travel_explore</span>
          <span>{t('library.search.openLibrary', { query: words })}</span>
          <span className="material-icons-outlined" aria-hidden="true">chevron_right</span>
        </button>
      )}
    </section>
  )
}
