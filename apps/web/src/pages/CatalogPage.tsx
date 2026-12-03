import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, capabilitiesFor, catalogApi, friendsApi, type BookReader, type CatalogBook, type ReaderCount, type CatalogWork, type WishlistItem } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useTranslation } from '../hooks/useTranslation'
import { SeoHead } from '../components/SeoHead'
import { EmptyState } from '../components/EmptyState'
import { LocalizedLink } from '../components/LocalizedLink'
import { emitDataChange } from '../lib/dataEvents'
import { CatalogCover } from '../components/library/CatalogCover'
import { DiscoverableSwitch, ReaderAvatar } from '../components/profile/FriendsSection'
import { platform } from '../platform'
import type { UserBook } from '../api/userBooks'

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

/** Add the book to "Want to read", or take it out. The answer is the new item, or null when it is out. */
async function toggleWanted(item: WishlistItem | null, book: CatalogBook): Promise<WishlistItem | null> {
  const next = item ? (await catalogApi.removeFromWishlist(item.id), null) : await catalogApi.addToWishlist(book)
  emitDataChange('wishlist')
  return next
}

function CatalogSearch() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { canUseFriends } = capabilitiesFor(user)
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const [text, setText] = useState(query)
  const [result, setResult] = useState<{ query: string; books?: CatalogBook[]; failed?: boolean } | null>(null)
  const [counts, setCounts] = useState<Map<string, ReaderCount>>(new Map())
  const [wanted, setWanted] = useState<WishlistItem[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  // The quick "Want to read" buttons need the list once. A guest has a list too.
  useEffect(() => {
    let live = true
    catalogApi.listWishlist().then((items) => { if (live) setWanted(items) }, () => {})
    return () => { live = false }
  }, [])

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
    catalogApi.search(query).then(
      (books) => { if (live) setResult({ query, books }) },
      () => { if (live) setResult({ query, failed: true }) },
    )
    return () => { live = false }
  }, [query])

  const toggle = async (book: CatalogBook) => {
    setBusy(book.workKey)
    try {
      const item = await toggleWanted(wanted.find((i) => i.workKey === book.workKey) ?? null, book)
      setWanted((list) => [...list.filter((i) => i.workKey !== book.workKey), ...(item ? [item] : [])])
    } catch {
      // The button stays as it was: the reader taps it again.
    } finally {
      setBusy(null)
    }
  }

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
        <button type="submit" className="catalog-search__button">{t('catalog.search')}</button>
      </form>
      <p className="catalog-page__source">{t('catalog.source')}</p>
      {result && !result.books && !result.failed && <p className="catalog-page__status">{t('catalog.searching')}</p>}
      {result?.failed && <p className="catalog-page__status" role="alert">{t('catalog.unavailable')}</p>}
      {result?.books?.length === 0 && <p className="catalog-page__status">{t('catalog.noResults', { query: result.query })}</p>}
      {!!result?.books?.length && (
        <ul className="catalog-results">
          {result.books.map((book) => {
            const on = wanted.some((i) => i.workKey === book.workKey)
            return (
            <li key={book.workKey}>
              <LocalizedLink to={`/catalog/works/${book.workKey}`} className="catalog-book">
                <CatalogCover title={book.title} coverId={book.coverId} />
                <span className="catalog-book__text">
                  <span className="catalog-book__title">{book.title}</span>
                  {book.author && <span className="catalog-book__author"> {book.author}</span>}
                  {book.firstPublishYear && <span className="catalog-book__year"> {book.firstPublishYear}</span>}
                  {readersLine(counts.get(book.workKey))}
                </span>
              </LocalizedLink>
              <button
                type="button"
                className={`catalog-book__want${on ? ' catalog-book__want--on' : ''}`}
                aria-label={t('catalog.wantToReadTitle', { title: book.title })}
                aria-pressed={on}
                disabled={busy === book.workKey}
                onClick={() => void toggle(book)}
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

/** The book card: what Open Library knows of the work, the main button, and who reads the book. */
export function CatalogWorkPage() {
  return (
    <div className="catalog-page">
      <BackLink />
      <NeedsSession><CatalogWorkCard /></NeedsSession>
    </div>
  )
}

/** Back to the search results or the "Want to read" tab. A card opened from a link goes to the library. */
function BackLink() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  // React Router keeps the index of the entry in history.state. Index 0: the card is the first page of this tab
  // (also after a redirect with replace), so there is no page to go back to.
  const hasPrevious = (window.history.state?.idx ?? 0) > 0
  return (
    <LocalizedLink
      to="/library"
      className="catalog-work__back"
      onClick={(e) => { if (hasPrevious) { e.preventDefault(); navigate(-1) } }}
    >
      <span className="material-icons-outlined" aria-hidden="true">arrow_back</span>
      {t('catalog.back')}
    </LocalizedLink>
  )
}

const same = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

/**
 * The reader's own copy of the work: the same title. A work with an author needs the same author, or a copy with
 * no author. A work with no author needs a copy with no author.
 */
function ownedCopy(books: UserBook[], work: Pick<CatalogWork, 'title' | 'author'>): UserBook | undefined {
  return books.find((b) => same(b.title, work.title) && (work.author ? !b.author || same(b.author, work.author) : !b.author))
}

function CatalogWorkCard() {
  const { t } = useTranslation()
  const { user, openAuthModal } = useAuth()
  const { canUseFriends, isGuest } = capabilitiesFor(user)
  const { workKey = '' } = useParams()
  const [work, setWork] = useState<CatalogWork | 'missing' | 'failed' | null>(null)
  const [item, setItem] = useState<WishlistItem | null>(null)
  const [books, setBooks] = useState<UserBook[]>([])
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
    // The library, to know if the reader has the book already. With no answer, the card shows "Want to read".
    platform.library.getUserBooks().then((b) => { if (live) setBooks(b) }, () => {})
    return () => { live = false }
  }, [workKey])

  if (work === null) return <p className="catalog-page__status">{t('catalog.loading')}</p>
  if (work === 'missing') return <p className="catalog-page__status">{t('catalog.notFound')}</p>
  if (work === 'failed') return <p className="catalog-page__status" role="alert">{t('catalog.unavailable')}</p>

  const owned = ownedCopy(books, work)

  const toggle = async () => {
    setBusy(true)
    try {
      setItem(await toggleWanted(item, work))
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
        {owned ? (
          // The reader has the book: the main button opens it. A book with no file yet opens its page.
          <LocalizedLink
            to={owned.status === 'Ready' ? `/library/my/${owned.id}/read` : `/library/my/${owned.id}`}
            className="catalog-work__want catalog-work__open"
          >
            {t('catalog.open')}
          </LocalizedLink>
        ) : (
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
        )}
        {item && !owned && (
          // The header's UploadButton owns the upload dialog and listens for this event.
          <button type="button" className="catalog-work__upload" onClick={() => window.dispatchEvent(new Event('textstack:open-upload'))}>
            {t('catalog.uploadFile')}
          </button>
        )}
        {canUseFriends && <BookReaders work={work} />}
        {isGuest && (
          <button type="button" className="catalog-work__upload" onClick={() => openAuthModal('register')}>
            {t('catalog.readers.guest')}
          </button>
        )}
        {work.description && <p className="catalog-work__description">{work.description}</p>}
        <a className="catalog-page__source" href={`https://openlibrary.org/works/${work.workKey}`} target="_blank" rel="noopener noreferrer">
          {t('catalog.source')}
        </a>
      </div>
    </article>
  )
}

/**
 * "Who reads this book" (#1758, #1771): the readers who show themselves on book cards and have this book (same
 * title, and same author when both have one). Friends come first. "Add friend" sends a friend request. With
 * nobody in the list, the section says so and shows the switch "Show me on book cards".
 */
function BookReaders({ work }: { work: CatalogWork }) {
  const { t } = useTranslation()
  const [readers, setReaders] = useState<BookReader[] | null>(null)
  const [discoverable, setDiscoverable] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    // Friends first, once, when the list comes. The sort is stable: the API's order stays inside each group.
    friendsApi.listReaders(work.workKey, work.title, work.author).then(
      (r) => { if (live) setReaders([...r].sort((a, b) => Number(b.isFriend) - Number(a.isFriend))) },
      () => {},
    )
    return () => { live = false }
  }, [work.workKey, work.title, work.author])

  const empty = readers?.length === 0
  useEffect(() => {
    if (!empty) return
    // Only an empty list shows the switch, so only then ask for its state.
    let live = true
    friendsApi.getFriends().then((s) => { if (live) setDiscoverable(s.discoverable) }, () => {})
    return () => { live = false }
  }, [empty])

  // No answer yet, or no answer at all (offline): no section.
  if (readers === null) return null

  const update = (userId: string, change: Partial<BookReader>) =>
    setReaders((list) => list?.map((r) => (r.userId === userId ? { ...r, ...change } : r)) ?? null)

  const request = async (reader: BookReader) => {
    setBusy(reader.userId)
    setFailed(false)
    try {
      const status = await friendsApi.sendRequest(reader.userId, work.workKey, work.title)
      // "accepted": the other reader had asked first, so they are friends now. Their request no longer waits.
      if (status === 'accepted') {
        update(reader.userId, { isFriend: true })
        emitDataChange('friends')
      } else {
        update(reader.userId, { requested: true })
      }
    } catch (e) {
      // 409: already friends (the other reader accepted in the meantime).
      if (e instanceof ApiError && e.status === 409) {
        update(reader.userId, { isFriend: true })
        emitDataChange('friends')
      } else {
        setFailed(true)
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="catalog-readers" aria-labelledby="catalog-readers-title">
      <h2 id="catalog-readers-title" className="catalog-readers__title">{t('catalog.readers.title')}</h2>
      {empty ? (
        <>
          <p className="catalog-readers__empty">{t('catalog.readers.empty')}</p>
          {discoverable !== null && <DiscoverableSwitch value={discoverable} onChange={setDiscoverable} />}
        </>
      ) : (
        <ul className="catalog-readers__list">
          {readers.map((r) => (
            <li key={r.userId} className="catalog-readers__item">
              <ReaderAvatar name={r.name} avatarUrl={r.avatarUrl} />
              {r.isFriend && r.fraction !== null ? (
                // A friend with progress: one line, "Vasyl · friend · 42%".
                <span className="catalog-readers__name">
                  {t('catalog.readers.friendProgress', { name: r.name, percent: Math.round(r.fraction * 100) })}
                </span>
              ) : (
                <span className="catalog-readers__name">{r.name}</span>
              )}
              {r.isFriend ? (
                r.fraction === null && <span className="catalog-readers__state">{t('catalog.readers.friend')}</span>
              ) : r.requested ? (
                <span className="catalog-readers__state">{t('catalog.readers.requested')}</span>
              ) : (
                <button type="button" className="catalog-readers__button" disabled={busy === r.userId} aria-label={t('catalog.readers.addFriendName', { name: r.name })} onClick={() => void request(r)}>
                  {t('catalog.readers.addFriend')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {failed && <p className="catalog-page__status" role="alert">{t('catalog.readers.failed')}</p>}
    </section>
  )
}
