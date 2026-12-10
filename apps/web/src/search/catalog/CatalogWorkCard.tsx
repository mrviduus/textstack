import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ApiError, capabilitiesFor, type CatalogWork, searchApi } from '@textstack/shared'
import { useAuth } from '../../context/AuthContext'
import { useTranslation } from '../../hooks/useTranslation'
import { ownedCopy } from '../works'
import { openUpload } from '../../lib/openUpload'
import { platform } from '../../platform'
import type { UserBook } from '../../api/userBooks'
import { SeoHead } from '../../components/SeoHead'
import { LocalizedLink } from '../../components/LocalizedLink'
import { BookReaders } from './BookReaders'
import { CatalogCover } from './CatalogCover'
import { useWantToRead } from './useWantToRead'

/** The book card: what Open Library knows of the work, the main button, and who reads the book. */
export function CatalogWorkCard() {
  const { t } = useTranslation()
  const { user, openAuthModal } = useAuth()
  const { canUseFriends, isGuest } = capabilitiesFor(user)
  const { workKey = '' } = useParams()
  const [work, setWork] = useState<CatalogWork | 'missing' | 'failed' | null>(null)
  const [books, setBooks] = useState<UserBook[]>([])
  const want = useWantToRead(workKey)

  useEffect(() => {
    let live = true
    setWork(null)
    searchApi.getWork(workKey).then(
      (w) => { if (live) setWork(w) },
      (e) => { if (live) setWork(e instanceof ApiError && e.status === 404 ? 'missing' : 'failed') },
    )
    // The library, to know if the reader has the book already. With no answer, the card shows "Want to read".
    platform.library.getUserBooks().then((b) => { if (live) setBooks(b) }, () => {})
    return () => { live = false }
  }, [workKey])

  if (work === null) return <p className="catalog-page__status">{t('catalog.loading')}</p>
  if (work === 'missing') return <p className="catalog-page__status">{t('catalog.notFound')}</p>
  if (work === 'failed') return <p className="catalog-page__status" role="alert">{t('catalog.unavailable')}</p>

  const owned = ownedCopy(books, work)
  const item = want.itemOf(workKey)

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
            disabled={want.busy === work.workKey}
            onClick={() => void want.toggle(work)}
          >
            {/* The mark says the state; aria-pressed says it to a screen reader. */}
            <span aria-hidden="true">{item ? '✓' : '♡'} </span>{t('catalog.wantToRead')}
          </button>
        )}
        {item && !owned && (
          <button type="button" className="catalog-work__upload" onClick={openUpload}>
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
