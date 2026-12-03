import { useEffect, useState, type FormEvent } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ApiError, capabilitiesFor, catalogApi, friendsApi, type BookReader, type CatalogBook, type CatalogWork, type WishlistItem } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useTranslation } from '../hooks/useTranslation'
import { SeoHead } from '../components/SeoHead'
import { EmptyState } from '../components/EmptyState'
import { LocalizedLink } from '../components/LocalizedLink'
import { emitDataChange } from '../lib/dataEvents'
import { CatalogCover } from '../components/library/CatalogCover'
import { ReaderAvatar } from '../components/profile/FriendsSection'

/** The catalog asks the API, so it needs a session: a guest session is enough. */
function NeedsSession({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const { t } = useTranslation()
  if (isLoading) return null
  if (!isAuthenticated) return <EmptyState icon="📚" title={t('catalog.title')} subtitle={t('library.signInPrompt')} />
  return <>{children}</>
}

/** Open Library search (#1752). The words are in the address, so Back from a book card shows the same results. */
export function CatalogSearchPage() {
  const { t } = useTranslation()
  return (
    <div className="catalog-page">
      <SeoHead title={t('catalog.title')} noindex />
      <h1 className="catalog-page__title">{t('catalog.title')}</h1>
      <NeedsSession><CatalogSearch /></NeedsSession>
    </div>
  )
}

function CatalogSearch() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const [text, setText] = useState(query)
  const [result, setResult] = useState<{ query: string; books?: CatalogBook[]; failed?: boolean } | null>(null)

  useEffect(() => {
    // Back and Forward change the address: the box and the results follow it.
    setText(query)
    if (!query) { setResult(null); return }
    let live = true
    setResult({ query })
    catalogApi.search(query).then(
      (books) => { if (live) setResult({ query, books }) },
      () => { if (live) setResult({ query, failed: true }) },
    )
    return () => { live = false }
  }, [query])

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
        <button type="submit" className="catalog-search__button">{t('catalog.search')}</button>
      </form>
      <p className="catalog-page__source">{t('catalog.source')}</p>
      {result && !result.books && !result.failed && <p className="catalog-page__status">{t('catalog.searching')}</p>}
      {result?.failed && <p className="catalog-page__status" role="alert">{t('catalog.unavailable')}</p>}
      {result?.books?.length === 0 && <p className="catalog-page__status">{t('catalog.noResults', { query: result.query })}</p>}
      {!!result?.books?.length && (
        <ul className="catalog-results">
          {result.books.map((book) => (
            <li key={book.workKey}>
              <LocalizedLink to={`/catalog/works/${book.workKey}`} className="catalog-book">
                <CatalogCover title={book.title} coverId={book.coverId} />
                <span className="catalog-book__text">
                  <span className="catalog-book__title">{book.title}</span>
                  {book.author && <span className="catalog-book__author"> {book.author}</span>}
                  {book.firstPublishYear && <span className="catalog-book__year"> {book.firstPublishYear}</span>}
                </span>
              </LocalizedLink>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** The book card: what Open Library knows of the work, and "Want to read". */
export function CatalogWorkPage() {
  return (
    <div className="catalog-page">
      <NeedsSession><CatalogWorkCard /></NeedsSession>
    </div>
  )
}

function CatalogWorkCard() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { workKey = '' } = useParams()
  const [work, setWork] = useState<CatalogWork | 'missing' | 'failed' | null>(null)
  const [item, setItem] = useState<WishlistItem | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    setWork(null)
    catalogApi.getWork(workKey).then(
      (w) => { if (live) setWork(w) },
      (e) => { if (live) setWork(e instanceof ApiError && e.status === 404 ? 'missing' : 'failed') },
    )
    catalogApi.listWishlist().then(
      (items) => { if (live) setItem(items.find((i) => i.workKey === workKey) ?? null) },
      () => {},
    )
    return () => { live = false }
  }, [workKey])

  if (work === null) return <p className="catalog-page__status">{t('catalog.loading')}</p>
  if (work === 'missing') return <p className="catalog-page__status">{t('catalog.notFound')}</p>
  if (work === 'failed') return <p className="catalog-page__status" role="alert">{t('catalog.unavailable')}</p>

  const toggle = async () => {
    setBusy(true)
    try {
      if (item) {
        await catalogApi.removeFromWishlist(item.id)
        setItem(null)
      } else {
        setItem(await catalogApi.addToWishlist(work))
      }
      emitDataChange('wishlist')
    } catch {
      // The button stays as it was: the reader taps it again.
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="catalog-work">
      <SeoHead title={work.title} noindex />
      <CatalogCover title={work.title} coverId={work.coverId} size="L" />
      <div className="catalog-work__text">
        <h1 className="catalog-work__title">{work.title}</h1>
        {work.author && <p className="catalog-work__author">{work.author}</p>}
        {work.firstPublishYear && <p className="catalog-work__year">{t('catalog.firstPublished', { year: work.firstPublishYear })}</p>}
        <button
          type="button"
          className={`catalog-work__want${item ? ' catalog-work__want--on' : ''}`}
          aria-pressed={!!item}
          disabled={busy}
          onClick={toggle}
        >
          {/* The mark says the state; aria-pressed says it to a screen reader. */}
          <span aria-hidden="true">{item ? '✓' : '♡'} </span>{t('catalog.wantToRead')}
        </button>
        {capabilitiesFor(user).canUseFriends && <BookReaders work={work} />}
        {work.description && <p className="catalog-work__description">{work.description}</p>}
        <a className="catalog-page__source" href={`https://openlibrary.org/works/${work.workKey}`} target="_blank" rel="noopener noreferrer">
          {t('catalog.source')}
        </a>
      </div>
    </article>
  )
}

/**
 * "Readers" (#1758): the readers who show themselves on book cards and have this book (same title, and same author
 * when both have one). "Read together" sends a friend request. Hidden when nobody has the book.
 */
function BookReaders({ work }: { work: CatalogWork }) {
  const { t } = useTranslation()
  const [readers, setReaders] = useState<BookReader[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    friendsApi.listReaders(work.workKey, work.title, work.author).then((r) => { if (live) setReaders(r) }, () => {})
    return () => { live = false }
  }, [work.workKey, work.title, work.author])

  if (readers.length === 0) return null

  const update = (userId: string, change: Partial<BookReader>) =>
    setReaders((list) => list.map((r) => (r.userId === userId ? { ...r, ...change } : r)))

  const request = async (reader: BookReader) => {
    setBusy(reader.userId)
    setFailed(false)
    try {
      const status = await friendsApi.sendRequest(reader.userId, work.workKey, work.title)
      // "accepted": the other reader had asked first, so they are friends now.
      update(reader.userId, status === 'accepted' ? { isFriend: true } : { requested: true })
    } catch (e) {
      // 409: already friends (the other reader accepted in the meantime).
      if (e instanceof ApiError && e.status === 409) update(reader.userId, { isFriend: true })
      else setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="catalog-readers" aria-labelledby="catalog-readers-title">
      <h2 id="catalog-readers-title" className="catalog-readers__title">{t('catalog.readers.title')}</h2>
      <ul className="catalog-readers__list">
        {readers.map((r) => (
          <li key={r.userId} className="catalog-readers__item">
            <ReaderAvatar name={r.name} avatarUrl={r.avatarUrl} />
            <span className="catalog-readers__name">{r.name}</span>
            {r.isFriend ? (
              <span className="catalog-readers__state">{t('catalog.readers.friend')}</span>
            ) : r.requested ? (
              <span className="catalog-readers__state">{t('catalog.readers.requested')}</span>
            ) : (
              <button type="button" className="catalog-readers__button" disabled={busy === r.userId} aria-label={t('catalog.readers.readTogetherWith', { name: r.name })} onClick={() => void request(r)}>
                {t('catalog.readers.readTogether')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {failed && <p className="catalog-page__status" role="alert">{t('catalog.readers.failed')}</p>}
    </section>
  )
}
