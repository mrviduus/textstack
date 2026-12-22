import { useState, useEffect, useMemo } from 'react'
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import type { UserBookDetail } from '../api/userBooks'
import { platform } from '../platform'
import { SeoHead } from '../components/SeoHead'
import { stringToColor } from '../utils/colors'
import { useCheckpoints } from '../components/library/BookCheckpointsSection'
import { BookNotes } from '../components/library/BookNotes'
import { BookChapters, useBookHighlights } from '../components/library/BookChapters'
import { AssistantMenu } from '../components/library/AssistantMenu'
import { BookActionMenu } from '../components/library/BookActionMenu'
import { COLOR_MAP } from '../reader/decorationColors'
import { BookDescription } from '../components/library/BookDescription'
import { useOnline } from '../hooks/useOnline'
import { currentReviewChapter, bookPages, plural, insightsApi } from '@textstack/shared'
import { useBookReviews } from '../hooks/useBookReviews'
import { useCoverRetry } from '../hooks/useCoverRetry'
import { useTranslation } from '../hooks/useTranslation'

/** #1953: the book page's tabs, in order; the first is the page with no `tab` in the address. */
const BOOK_TABS = ['chapters', 'notes', 'highlights', 'about'] as const
type BookTab = typeof BOOK_TABS[number]

interface SavedProgress {
  chapterSlug?: string
  chapterNumber?: number // legacy format
  page: number
  percent: number
}

export function UserBookDetailPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const tab: BookTab = BOOK_TABS.find((name) => name === asked) ?? 'chapters'
  // A new history entry: Back goes to the tab before. Chapters is the page with no `tab`.
  const chooseTab = (name: BookTab) => setParams((p) => {
    const next = new URLSearchParams(p)
    if (name === 'chapters') next.delete('tab')
    else next.set('tab', name)
    return next
  })
  const { isAuthenticated } = useAuth()
  const online = useOnline()
  // Android opens a book of the device with no session.
  const canView = isAuthenticated || platform.library.withoutSession
  const { language } = useLanguage()
  const [book, setBook] = useState<UserBookDetail | null>(null)
  const [coverHidden, onCoverError, coverSrc] = useCoverRetry(platform.library.getUserBookCoverUrl(book?.coverPath))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { reviews, insights, reload: reloadInsights } = useBookReviews(isAuthenticated && book?.hasFile ? { userBookId: book.id } : null)
  const checkpoints = useCheckpoints(isAuthenticated && book ? book.id : null)
  const highlights = useBookHighlights(isAuthenticated && book?.hasFile && book.fileId ? { bookId: book.id, fileId: book.fileId } : null)

  // The server's position is the truth (the library card already shows it); localStorage only
  // knows what THIS browser read, so on any other device a 44%-read book said "Start Reading" and
  // the Assistant menu had no current chapter.
  const [serverProgress, setServerProgress] = useState<{ chapterSlug: string | null; percent: number | null } | null>(null)
  useEffect(() => {
    if (!id || !canView) return
    let live = true
    platform.library.getUserBookProgress(id).then(p => { if (live) setServerProgress(p) })
    return () => { live = false }
  }, [id, canView, isAuthenticated])

  const savedProgress = useMemo((): SavedProgress | null => {
    if (!id) return null
    if (serverProgress?.chapterSlug) {
      return { chapterSlug: serverProgress.chapterSlug, page: 0, percent: serverProgress.percent ?? 0 }
    }
    try {
      const stored = localStorage.getItem(`userbook.progress.${id}`)
      if (!stored) return null
      return JSON.parse(stored) as SavedProgress
    } catch {
      return null
    }
  }, [id, serverProgress])

  // Determine continue reading target
  const continueReadingSlug = useMemo(() => {
    if (!savedProgress || !book?.chapters) return null

    // New format: chapterSlug
    if (savedProgress.chapterSlug) {
      const chapter = book.chapters.find(c => c.slug === savedProgress.chapterSlug)
      if (chapter) return chapter.slug || String(chapter.chapterNumber)
    }

    // Legacy format: chapterNumber
    if (savedProgress.chapterNumber) {
      const chapter = book.chapters.find(c => c.chapterNumber === savedProgress.chapterNumber)
      if (chapter) return chapter.slug || String(chapter.chapterNumber)
    }

    return null
  }, [savedProgress, book?.chapters])

  useEffect(() => {
    if (!id || !canView) return

    let cancelled = false
    setLoading(true)
    setError(null)

    platform.library.getUserBook(id)
      .then((data) => {
        if (!cancelled) setBook(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => { cancelled = true }
  }, [id, canView, isAuthenticated])

  if (!canView) {
    return (
      <>
      <div className="user-book-detail">
        <SeoHead title="My Book" noindex />
        <div className="user-book-detail__empty">
          <p>Sign in to view your uploaded books.</p>
        </div>
      </div>
      </>
    )
  }

  if (loading) {
    return (
      <>
      <div className="user-book-detail">
        <SeoHead title="Loading..." noindex />
        <div className="user-book-detail__loading">Loading...</div>
      </div>
      </>
    )
  }

  if (error || !book) {
    return (
      <>
      <div className="user-book-detail">
        <SeoHead title="Book Not Found" noindex />
        <div className="user-book-detail__error">
          <h2>Error</h2>
          <p>{error || 'Book not found'}</p>
          <Link to={`/${language}/library`} className="user-book-detail__back">
            Back to Library
          </Link>
        </div>
      </div>
      </>
    )
  }

  const hasOriginalPdf = !!book.hasOriginalPdf
  // The chapters with a level and a start (the server's TOC); none on a book whose TOC is not synced yet.
  // A file with no contents of its own lists its sections ("Section 1"…): no map, the two lists.
  const tocEntries = book.chapters.flatMap(c => (c.slug && typeof c.fraction === 'number'
    ? [{ key: c.slug, title: c.title, depth: c.depth ?? 0, fraction: c.fraction, section: c.section }] : []))
  const toc = tocEntries.some(e => !e.key.startsWith('section-')) ? tocEntries : []
  const pages = bookPages(book)
  // The reader opens the file itself once its bytes are in (ADR-033).
  const canRead = !!book.hasFile
  const readerBase = `/${language}/library/my/${book.id}`
  const readHref = continueReadingSlug
    ? `${readerBase}/read/${continueReadingSlug}`
    : hasOriginalPdf
      ? `${readerBase}/read` // chapterless Original (instant read)
      : book.chapters.length > 0
        ? `${readerBase}/read/${book.chapters[0].slug || book.chapters[0].chapterNumber}`
        : `${readerBase}/read`

  return (
    <>
    <div className="user-book-detail">
      <SeoHead title={book.title} noindex />

      <div className="user-book-detail__header">
        <Link to={`/${language}/library`} className="user-book-detail__back-link">
          ← Back to Library
        </Link>
      </div>

      <div className="user-book-detail__content">
        <div className="user-book-detail__cover">
          {!coverHidden ? (
            <img src={coverSrc} alt={book.title} onError={onCoverError} />
          ) : (
            <div
              className="user-book-detail__cover-placeholder"
              style={{ backgroundColor: stringToColor(book.title) }}
            >
              {book.title?.[0] || '?'}
            </div>
          )}
        </div>

        <div className="user-book-detail__info">
          {/* #1953: the title, and the menu of the other actions beside it. */}
          <div className="user-book-detail__title-row">
            <h1 className="user-book-detail__title">{book.title}</h1>
            {canRead && (
              <BookActionMenu
                book={{ id: book.id, title: book.title, status: book.status, completedAt: book.completedAt, chapterCount: book.chapters.length, sharedBy: book.sharedBy, fileFormat: book.fileFormat }}
                onPage
                onChange={() => platform.library.getUserBook(book.id).then(setBook, () => {})}
                onDeleted={() => navigate(`/${language}/library`)}
                extra={(close) => (
                  <>
                    {/* The book's own contents, in the reader (its Contents panel opens with the book). */}
                    <Link to={`${readerBase}/read?contents=1`} className="book-card-menu__item" role="menuitem" onClick={close}>
                      {t('library.bookTabs.contents')}
                    </Link>
                    {/* The file you uploaded: the server's, not offered with no session (Android, a book on the device). */}
                    {isAuthenticated && (
                      <a className="book-card-menu__item" role="menuitem" href={platform.library.getUserBookFileUrl(book.id)} download onClick={close}>
                        {t('library.bookTabs.download')}
                      </a>
                    )}
                  </>
                )}
              />
            )}
          </div>

          {book.author && (
            <p className="user-book-detail__author">{book.author}</p>
          )}
          {book.sharedBy && (
            <p className="user-book-detail__author">{t('library.grants.from', { name: book.sharedBy.name })}</p>
          )}

          {canRead && book.completedAt && (
            <div className="user-book-detail__completed">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              Read
            </div>
          )}

          <div className="user-book-detail__actions">
            {canRead && (
              <Link
                to={readHref}
                className="user-book-detail__read-btn"
              >
                {continueReadingSlug ? 'Continue Reading' : 'Start Reading'}
              </Link>
            )}

            {canRead && (
              <AssistantMenu
                book={{
                  title: book.title,
                  author: book.author,
                  bookId: book.id,
                  progressFraction: savedProgress?.percent ?? null,
                  chapterTitle: book.chapters.find(c => c.slug === continueReadingSlug)?.title ?? null,
                }}
                current={currentReviewChapter(book.chapters, continueReadingSlug, reviews)}
              />
            )}

          </div>
        </div>
      </div>

      {/* #1953: the tabs; the tab is in the address, so Refresh and Back keep it. */}
      <div className="book-tabs" role="tablist" aria-label={book.title}>
        {BOOK_TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`book-tab-${name}`}
            aria-selected={tab === name}
            aria-controls="book-tab-panel"
            className={`book-tabs__tab${tab === name ? ' book-tabs__tab--active' : ''}`}
            onClick={() => chooseTab(name)}
          >
            {t(`library.bookTabs.${name}`)}
          </button>
        ))}
      </div>
      <div className="book-tabs__panel" role="tabpanel" id="book-tab-panel" aria-labelledby={`book-tab-${tab}`}>
        {tab === 'chapters' && (toc.length > 0 ? (
          <BookChapters
            toc={toc}
            at={book.atFraction ?? null}
            frontier={book.frontierFraction ?? null}
            finished={!!book.completedAt}
            insights={canRead ? insights : []}
            checkpoints={checkpoints}
            highlights={highlights}
            readerBase={readerBase}
          />
        ) : (
          <p className="book-tabs__empty">{t('library.bookTabs.noChapters')}</p>
        ))}
        {tab === 'notes' && (
          <BookNotes toc={toc} insights={canRead ? insights : []} checkpoints={checkpoints}
            // #1959: the reader writes on an own book only (a friend's book has no notes of the reader), online.
            edit={canRead && isAuthenticated && online && !book.sharedBy ? {
              save: (chapterKey, text) => insightsApi.saveNote(book.id, chapterKey, text).then(reloadInsights),
              remove: (id) => insightsApi.deleteInsight(id).then(reloadInsights),
            } : undefined} />
        )}
        {tab === 'highlights' && (highlights.length > 0 ? (
          <ol className="book-insights__list book-map__items">
            {highlights.map((h) => (
              <li key={h.id} className="book-map__highlight">
                <Link to={`${readerBase}/read?highlight=${h.id}`} className="book-map__highlight-link">
                  <span className="book-map__swatch" style={{ backgroundColor: COLOR_MAP[h.color as keyof typeof COLOR_MAP] ?? COLOR_MAP.yellow }} aria-hidden="true" />
                  <span className="book-map__highlight-body">
                    <span className="book-map__highlight-text">{h.text}</span>
                    {h.note && <span className="book-map__highlight-note">{h.note}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <p className="book-tabs__empty">{t('library.bookTabs.noHighlights')}</p>
        ))}
        {tab === 'about' && (
          <>
      <BookDescription
        text={book.description}
        canEdit={isAuthenticated && online}
        onSave={async (text) => {
          const description = await platform.library.setUserBookDescription(book.id, text)
          setBook((b) => (b && b.id === book.id ? { ...b, description } : b))
          return description
        }}
      />

      <div className="user-book-detail__meta">
        <span>Language: {book.language}</span>
        {book.genre && <span>{book.genre}</span>}
        {book.publishedYear && <span>{book.publishedYear}</span>}
        {pages && (
          <span>{plural(pages.pages, 'page', 'pages', `${pages.exact ? '' : '~'}${pages.pages.toLocaleString()} {noun}`)}</span>
        )}
      </div>
          </>
        )}
      </div>

    </div>
    </>
  )
}
