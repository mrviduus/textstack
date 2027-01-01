import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ApiError, bookLinkApi, type LinkedBook } from '@textstack/shared'
import { uploadErrorMessage } from '../api/sync'
import { LocalizedLink } from '../components/LocalizedLink'
import { ReaderAvatar } from '../components/friends/ReaderAvatar'
import { PublishedCover } from '../components/profile/PublishedCover'
import { SeoHead } from '../components/SeoHead'
import { useLanguage } from '../context/LanguageContext'
import { useTranslation } from '../hooks/useTranslation'
import { useUploadSession } from '../hooks/useUploadSession'
import { emitDataChanges } from '../lib/dataEvents'
import { platform } from '../platform'

/**
 * The page behind a book link (ADR-042), `/shared#<key>`: the book, and what to do with it. Download needs no account.
 * Read and Add to my library put a copy of the file in the visitor's own library, as an upload does.
 */
export function SharedBookPage() {
  const { t } = useTranslation()
  const { getLocalizedPath } = useLanguage()
  const navigate = useNavigate()
  const withSession = useUploadSession()
  const key = useLocation().hash.slice(1)
  const [book, setBook] = useState<LinkedBook | 'none' | 'failed' | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setBook(null)
    setError(null)
    bookLinkApi.getLinkedBook(key).then(
      (b) => { if (live) setBook(b) },
      (e) => { if (live) setBook(e instanceof ApiError && e.status === 404 ? 'none' : 'failed') },
    )
    return () => { live = false }
  }, [key, attempt])

  if (book === null) return <main className="catalog-page"><SeoHead title={t('sharedBook.title')} noindex /></main>
  if (typeof book === 'string') {
    return (
      <main className="catalog-page">
        <SeoHead title={t('sharedBook.title')} noindex />
        <h1 className="catalog-page__title">{t('sharedBook.title')}</h1>
        <p className="catalog-page__status">{t(book === 'failed' ? 'sharedBook.failed' : 'sharedBook.none')}</p>
        {book === 'failed'
          ? <button type="button" className="catalog-readers__button" onClick={() => setAttempt((n) => n + 1)}>{t('common.retry')}</button>
          : <LocalizedLink to="/library" className="profile-page__link">{t('invite.library')}</LocalizedLink>}
      </main>
    )
  }

  const add = async (then: '' | '/read') => {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(bookLinkApi.linkedFileUrl(key))
      if (!response.ok) throw new Error(`The file of the link: ${response.status}`)
      // A book that the visitor has already opens as it is: the upload finds it by its bytes.
      const { userBookId } = await platform.library.uploadUserBook(new File([await response.blob()], book.fileName))
      emitDataChanges(['user-books', 'shelves'])
      navigate(getLocalizedPath(`/library/my/${userBookId}${then}`))
    } catch (e) {
      setError(uploadErrorMessage(e, t) ?? t('sharedBook.addFailed'))
      setBusy(false)
    }
  }

  return (
    <main className="catalog-page">
      <SeoHead title={book.title} noindex />
      {book.senderName && (
        <div className="shared-book__from">
          <ReaderAvatar name={book.senderName} avatarUrl={book.senderAvatarUrl} />
          <p>{t('sharedBook.from', { name: book.senderName })}</p>
        </div>
      )}
      <article className="catalog-work">
        <PublishedCover src={book.hasCover ? bookLinkApi.linkedCoverUrl(key) : null} title={book.title} />
        <div className="catalog-work__text">
          <h1 className="catalog-work__title">{book.title}</h1>
          {book.author && <p className="catalog-work__author">{book.author}</p>}
          <div className="shared-book__actions">
            <button type="button" className="catalog-work__want" disabled={busy} onClick={() => withSession(() => void add('/read'))}>{t('sharedBook.read')}</button>
            <button type="button" className="catalog-readers__button" disabled={busy} onClick={() => withSession(() => void add(''))}>{t('sharedBook.add')}</button>
            <a className="catalog-readers__button" href={bookLinkApi.linkedFileUrl(key)} download={book.fileName}>{t('sharedBook.download')}</a>
          </div>
          <p className="catalog-page__status" role="status">{t(busy ? 'sharedBook.adding' : 'sharedBook.free')}</p>
          {error && <p className="catalog-page__status" role="alert">{error}</p>}
          <p className="catalog-page__status">{t('sharedBook.kindle')}</p>
          {book.description && <p className="catalog-work__description">{book.description}</p>}
        </div>
      </article>
    </main>
  )
}
