import { useEffect, useRef } from 'react'
import { useTranslation } from '../../../hooks/useTranslation'

/** The library's one search field (#1770). Cmd+F focuses it, Escape clears it, Enter searches Open Library. */
export function LibrarySearch({ value, onChange, onSubmit }: {
  value: string
  onChange: (next: string) => void
  /** Enter: search Open Library for the words. */
  onSubmit?: () => void
}) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)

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
    </div>
  )
}

