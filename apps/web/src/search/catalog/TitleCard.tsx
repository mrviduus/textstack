import { useSearchParams } from 'react-router-dom'
import { capabilitiesFor } from '@textstack/shared'
import { useAuth } from '../../context/AuthContext'
import { useTranslation } from '../../hooks/useTranslation'
import { SeoHead } from '../../components/SeoHead'
import { BackLink } from './BackLink'
import { NeedsSession } from './NeedsSession'
import { BookReaders } from './BookReaders'
import { CatalogCover } from './CatalogCover'

/**
 * The card of a book that other readers have and Open Library does not (#1876): its title, its author and who reads
 * it, with "Ask to read". No "Want to read": that list holds Open Library works only.
 */
/** The page of the card (#1876), at /catalog/books?title=. */
export function CatalogTitlePage() {
  return (
    <div className="catalog-page">
      <BackLink />
      <NeedsSession><TitleCard /></NeedsSession>
    </div>
  )
}

function TitleCard() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [params] = useSearchParams()
  const title = params.get('title')?.trim()
  const author = params.get('author')?.trim() || null
  if (!title) return <p className="catalog-page__status" role="alert">{t('catalog.notFound')}</p>

  return (
    <article className="catalog-work">
      <SeoHead title={title} noindex />
      <CatalogCover title={title} coverId={null} size="L" />
      <div className="catalog-work__text">
        <h1 className="catalog-work__title">{title}</h1>
        {author && <p className="catalog-work__author">{author}</p>}
        {capabilitiesFor(user ?? null).canUseFriends && <BookReaders work={{ workKey: null, title, author }} />}
      </div>
    </article>
  )
}
