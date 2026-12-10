import type { WishlistItem } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { workPath } from '../works'
import type { UserBook } from '../../api/userBooks'
import { LocalizedLink } from '../../components/LocalizedLink'
import { UploadBookListItem } from '../../components/library/UploadBookListItem'
import { bookChip } from './bookChip'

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
                <LocalizedLink to={workPath(item.workKey)} className="library-search-results__name">{item.title}</LocalizedLink>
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
