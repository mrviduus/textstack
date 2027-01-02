import { useState, useEffect } from 'react'
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import type { UserBookDetail } from '../api/userBooks'
import { platform } from '../platform'
import { SeoHead } from '../components/SeoHead'
import { stringToColor } from '../utils/colors'
import { useCheckpoints } from '../components/library/CheckpointItem'
import { BookNotes } from '../components/library/BookNotes'
import { BookChapters, useBookHighlights } from '../components/library/BookChapters'
import { BookCards } from '../components/library/BookCards'
import { FriendMaterials, useSharedMaterials } from '../components/library/FriendMaterials'
import { BookReview } from '../components/library/BookReview'
import { AssistantMenu } from '../components/library/AssistantMenu'
import { ShareMenu } from '../components/library/ShareMenu'
import { BookActionMenu } from '../components/library/BookActionMenu'
import { COLOR_MAP } from '../reader/decorationColors'
import { BookDescription } from '../components/library/BookDescription'
import { useOnline } from '../hooks/useOnline'
import { useDataChange } from '../lib/dataEvents'
import { chapterAtFraction, currentReviewChapter, bookPages, plural, insightsApi } from '@textstack/shared'
import { useBookReviews } from '../hooks/useBookReviews'
import { useCoverRetry } from '../hooks/useCoverRetry'
import { useTranslation } from '../hooks/useTranslation'
import { Drop } from '../components/Drop'

/** #1953: the book page's tabs, in order; the first is the page with no `tab` in the address. */
const BOOK_TABS = ['chapters', 'notes', 'highlights', 'review', 'about'] as const
/** `friend`: "From {name}", only on a friend's book whose owner opened their materials (ADR-036 section 5). */
type BookTab = typeof BOOK_TABS[number] | 'friend'

/** The chapter at the reader's place in the current file, by where each chapter starts; by an even share when a TOC does not say. */
function chapterHere({ chapters, atFraction: at }: UserBookDetail): string | null {
  if (at == null) return null
  const known = chapters.flatMap((c) => (c.slug ? [{ chapterKey: c.slug, start: c.fraction }] : []))
  if (known.some((c) => c.start === undefined)) return chapterAtFraction(known, at)
  // Chapters in one file share a start (the TOC knows a file's start only): the first of them, as the chapter map shows.
  const start = known.filter((c) => c.start! <= at).pop()?.start
  return (known.find((c) => c.start === start) ?? known[0])?.chapterKey ?? null
}

export function UserBookDetailPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  // A new history entry: Back goes to the tab before. Chapters is the page with no `tab`.
  const chooseTab = (name: BookTab) => setParams((p) => {
    const next = new URLSearchParams(p)
    if (name === 'chapters') next.delete('tab')
    else next.set('tab', name)
    return next
  })
  const { isAuthenticated, user } = useAuth()
  const online = useOnline()
  // Android opens a book of the device with no session.
  const canView = isAuthenticated || platform.library.withoutSession
  const { language } = useLanguage()
  const [book, setBook] = useState<UserBookDetail | null>(null)
  const [coverHidden, onCoverError, coverSrc] = useCoverRetry(platform.library.getUserBookCoverUrl(book?.coverPath))
  const [error, setError] = useState<{ id: string; message: string; gone: boolean } | null>(null)
  const { reviews, insights, reload: reloadInsights } = useBookReviews(isAuthenticated && book?.hasFile ? { userBookId: book.id } : null)
  const checkpoints = useCheckpoints(isAuthenticated && book ? book.id : null)
  const highlights = useBookHighlights(isAuthenticated && book?.hasFile && book.fileId ? { bookId: book.id, fileId: book.fileId } : null)

  // Android (#2088): the phone's own page shows first (`show`), and its chapters can still wait for the server.
  const [waiting, setWaiting] = useState(false)
  // A change of the book here, or a sync that ended (Android): the page is read again, with no "Loading".
  const [version, setVersion] = useState(0)
  const reload = () => setVersion((v) => v + 1)
  useDataChange('sync', reload)
  // Asked again with each change of the tab: what the owner closed goes soon.
  const materials = useSharedMaterials(isAuthenticated && online && book?.id === id && book?.sharedBy ? book.id : null, `${version}/${asked}`)
  const tab: BookTab = asked === 'friend' && materials ? 'friend' : BOOK_TABS.find((name) => name === asked) ?? 'chapters'
  // Another account: the page of the one before never stays.
  useEffect(() => { setBook(null); setError(null) }, [user?.id])
  useEffect(() => {
    if (!id || !canView) return

    let cancelled = false
    const show = (data: UserBookDetail, more: boolean) => {
      if (cancelled) return
      setBook(data)
      setWaiting(more)
      setError(null)
    }
    platform.library.getUserBook(id, show)
      .then((data) => show(data, false))
      .catch((err) => {
        if (!cancelled) setError({ id, message: err.message, gone: err.status === 404 })
      })

    return () => { cancelled = true }
  }, [id, canView, isAuthenticated, user?.id, version])

  const shown = book?.id === id ? book : null
  const failed = error?.id === id ? error : null
  const continueReadingSlug = shown ? chapterHere(shown) : null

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

  if (!shown && !failed) {
    return (
      <>
      <div className="user-book-detail">
        <SeoHead title="Loading..." noindex />
        <div className="user-book-detail__loading">Loading...</div>
      </div>
      </>
    )
  }

  // A page that shows stays when a later read fails, unless the book is gone.
  if (!shown || !book || failed?.gone) {
    return (
      <>
      <div className="user-book-detail">
        <SeoHead title="Book Not Found" noindex />
        <div className="user-book-detail__error">
          <h2>Error</h2>
          <p>{failed?.message || 'Book not found'}</p>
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
                book={{ id: book.id, title: book.title, status: book.status, completedAt: book.completedAt, chapterCount: book.chapters.length, author: book.author, coverPath: book.coverPath, sharedBy: book.sharedBy, fileFormat: book.fileFormat }}
                onPage
                onChange={reload}
                onDeleted={() => navigate(`/${language}/library`)}
                extra={(close) => (
                  <>
                    {/* The book's own contents, in the reader (its Contents panel opens with the book). */}
                    <Link to={`${readerBase}/read?contents=1`} className="book-card-menu__item" role="menuitem" onClick={close}>
                      {t('library.bookTabs.contents')}
                    </Link>
                    {/* The file you uploaded: the server's, not offered with no session (Android, a book on the device), nor for a friend's book. */}
                    {isAuthenticated && !book.sharedBy && (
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
                className="user-book-detail__read-btn press-main"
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
                  progressFraction: continueReadingSlug ? book.atFraction ?? 0 : null,
                  chapterTitle: book.chapters.find(c => c.slug === continueReadingSlug)?.title ?? null,
                }}
                current={currentReviewChapter(book.chapters, continueReadingSlug, reviews)}
              />
            )}

            {canRead && <ShareMenu book={book} />}
          </div>

          <BookDescription
            key={book.id}
            text={book.description}
            canEdit={isAuthenticated && online}
            onSave={async (text) => {
              const description = await platform.library.setUserBookDescription(book.id, text)
              setBook((b) => (b && b.id === book.id ? { ...b, description } : b))
              // A read on its way has the old text: it is dropped.
              reload()
              return description
            }}
          />
        </div>
      </div>

      {/* #1953: the tabs; the tab is in the address, so Refresh and Back keep it. */}
      <div className="book-tabs" role="tablist" aria-label={book.title}><Drop line={0} />
        {(materials ? [...BOOK_TABS, 'friend' as const] : BOOK_TABS).map((name) => (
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
            {name === 'friend' ? t('library.grants.from', { name: book.sharedBy?.name ?? '' }) : t(`library.bookTabs.${name}`)}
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
          <p className="book-tabs__empty">{waiting ? failed?.message ?? 'Loading...' : t('library.bookTabs.noChapters')}</p>
        ))}
        {tab === 'notes' && (
          <BookNotes toc={toc} insights={canRead ? insights : []} checkpoints={checkpoints} readerBase={canRead ? readerBase : undefined}
            // #1959: online. On a friend's book too: the notes are the reader's own, on their own row of the book.
            edit={canRead && isAuthenticated && online ? {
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
        {tab === 'review' && (isAuthenticated
          ? (
            <>
              <BookReview bookId={book.id} reviewPath={`/${language}/vocabulary/review`} />
              <BookCards bookId={book.id} chapters={toc} reviewPath={`/${language}/vocabulary/review`} />
            </>
          )
          : <p className="book-tabs__empty">{t('library.review.empty')}</p>)}
        {tab === 'friend' && materials && book.sharedBy && (
          <FriendMaterials userId={book.sharedBy.userId} name={book.sharedBy.name} materials={materials} toc={toc} readerBase={readerBase} />
        )}
        {tab === 'about' && (
          <div className="user-book-detail__meta">
            <span>Language: {book.language}</span>
            {book.genre && <span>{book.genre}</span>}
            {book.publishedYear && <span>{book.publishedYear}</span>}
            {pages && (
              <span>{plural(pages.pages, 'page', 'pages', `${pages.exact ? '' : '~'}${pages.pages.toLocaleString()} {noun}`)}</span>
            )}
          </div>
        )}
      </div>

    </div>
    </>
  )
}
