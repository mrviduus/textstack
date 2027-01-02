// Uploaded (user) book row in the library list view. Extracted verbatim from
// LibraryPage.tsx (R6 slice-1) — presentational; `key` stays at the call site.
import { Link } from 'react-router-dom'
import type { UserBook } from '../../api/userBooks'
import { platform } from '../../platform'
import { BookActionMenu } from './BookActionMenu'
import { useCoverRetry } from '../../hooks/useCoverRetry'
import { useNeedsNetwork } from '../../hooks/useOnline'
import { stringToColor } from '../../utils/colors'
import { formatTimeAgo } from '@textstack/shared'

export function UploadBookListItem({
  book,
  language,
  highlighted,
  onChange,
  chip,
  t,
}: {
  book: UserBook
  language: string
  highlighted: boolean
  onChange: () => void
  /** The state of the book in the search results (#1770), for example "Reading 42%". */
  chip?: string
  t: (key: string, vars?: Record<string, string | number>) => string
}) {
  // Ready = the file's bytes are in: the reader parses the file itself (ADR-033).
  const readable = book.status === 'Ready'
  const needsNetwork = useNeedsNetwork(book)
  const opens = readable && !needsNetwork
  const percent = book.progressPercent ?? 0
  // The row opens the book's page; "Continue" goes straight into the text.
  const destination = opens ? `/${language}/library/my/${book.id}` : '#'
  // A PDF's position is a page, not a chapter — its Original reader resumes it from /read.
  const continueHref = book.progressChapterSlug
    ? `/${language}/library/my/${book.id}/read/${book.progressChapterSlug}`
    // A started book with no chapter (a PDF, or a device row with no chapter yet): the reading screen opens at its position.
    : percent > 0
      ? `/${language}/library/my/${book.id}/read`
      : null
  const showContinue = opens && !!continueHref && !book.completedAt
  const coverUrl = platform.library.getUserBookCoverUrl(book.coverPath)
  const [coverHidden, onCoverError, coverSrc] = useCoverRetry(coverUrl)
  const cover = (
    <>
      {/* Lazy: a library of 200 books loads only the covers near the screen (#2076). `loading` before `src`: Safari starts the load at `src`. */}
      {!coverHidden && <img loading="lazy" src={coverSrc} alt={book.title} onError={onCoverError} />}
      <div
        className={`library-list-item__cover-placeholder ${coverHidden ? '' : 'hidden'}`}
        style={{ backgroundColor: stringToColor(book.title) }}
      >
        {book.title?.[0] || '?'}
      </div>
    </>
  )
  return (
    <article data-book-id={book.id} className={`library-list-item${highlighted ? ' library-list-item--highlighted' : ''}${needsNetwork ? ' library-list-item--needs-network' : ''}`}>
      {opens
        ? <Link to={destination} className="library-list-item__cover">{cover}</Link>
        : <div className="library-list-item__cover library-list-item__cover--disabled">{cover}</div>}
      <div className="library-list-item__content">
        {opens ? (
          <Link to={destination} className="library-list-item__title">
            {book.title}
          </Link>
        ) : (
          <span className="library-list-item__title">{book.title}</span>
        )}
        {/* Shown in the phone's compact row (books.css). */}
        {book.author && <span className="library-list-item__author">{book.author}</span>}
        {readable && book.completedAt && (
          <div className="library-list-item__progress">
            <div className="library-list-item__progress-header">
              <span className="library-list-item__completed-text">Read</span>
            </div>
          </div>
        )}
        {readable && !book.completedAt && (
          <div className="library-list-item__progress">
            <div className="library-list-item__progress-header">
              <span>{t('library.readingProgress')}</span>
              <span className="library-list-item__progress-percent">{Math.round(percent * 100)}%</span>
            </div>
            <div className="library-list-item__progress-bar">
              <div
                className="library-list-item__progress-fill"
                style={{ width: `${Math.round(percent * 100)}%` }}
              />
            </div>
          </div>
        )}
        <div className="library-list-item__info">
          {chip && <span className="library-search-results__chip">{chip}</span>}
          {book.sharedBy && (
            <span className="library-list-item__info-item">{t('library.grants.from', { name: book.sharedBy.name })}</span>
          )}
          {book.chapterCount > 0 && (
            <span className="library-list-item__info-item">
              {book.chapterCount} {t('library.chapters')}
            </span>
          )}
          {readable && book.progressUpdatedAt && (
            <span className="library-list-item__info-item">
              <span className="material-icons-outlined">schedule</span>
              {t('library.lastRead')} {formatTimeAgo(book.progressUpdatedAt)}
            </span>
          )}
          {needsNetwork && (
            <span className="library-list-item__info-item">
              <span className="material-icons-outlined" aria-hidden="true">cloud_off</span>
              {t('library.needsNetwork')}
            </span>
          )}
          {!readable && (
            <span className="library-list-item__info-item library-list-item__info-item--error">
              <span className="material-icons-outlined">error</span>
              {t('library.failed')}
            </span>
          )}
        </div>
      </div>
      <div className="library-list-item__actions">
        {showContinue && (
          <Link to={continueHref!} className="library-continue press-main">{t('library.continue')}</Link>
        )}
        <BookActionMenu book={book} onChange={onChange} />
      </div>
    </article>
  )
}
