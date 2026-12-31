import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ApiError, profilesApi, type PublicProfile } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { useTranslation } from '../hooks/useTranslation'
import { siteUrl } from '../lib/siteUrl'
import { SeoHead } from '../components/SeoHead'
import { Connect } from '../components/friends/Connect'
import { ReaderAvatar } from '../components/friends/ReaderAvatar'
import { PublishedCover } from '../components/profile/PublishedCover'

/**
 * The public profile of a reader (ADR-041), by link, with no sign-in: the name, the photo and the published books. A
 * visitor can ask to be friends ("Connect"). The reader's own page has the link to copy, and "Take it back" per book.
 */
export function PublicProfilePage() {
  const { t } = useTranslation()
  const { getLocalizedPath } = useLanguage()
  const { userId = '' } = useParams<{ userId: string }>()
  const { user } = useAuth()
  const own = user?.id === userId
  /** `none`: nothing is public here, or there is no such reader (the server does not say which). */
  const [profile, setProfile] = useState<PublicProfile | 'none' | 'failed' | null>(null)
  const [copied, setCopied] = useState<'publicProfile.copied' | 'publicProfile.copyFailed' | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  // The router keeps the scroll of the page before: from the end of a long library, this page would look empty.
  // Braces: `scrollTo` gives a Promise in newer Chrome, and React would call it as the cleanup.
  useEffect(() => { window.scrollTo(0, 0) }, [userId])
  useEffect(() => {
    let live = true
    setProfile(null)
    setCopied(null)
    setFailed(false)
    profilesApi.getProfile(userId).then(
      (p) => { if (live) setProfile(p) },
      // 400: the address has no real id.
      (e) => { if (live) setProfile(e instanceof ApiError && (e.status === 404 || e.status === 400) ? 'none' : 'failed') },
    )
    return () => { live = false }
  }, [userId, attempt])

  if (profile === null) return <main className="catalog-page"><SeoHead title={t('publicProfile.title')} noindex /></main>
  if (typeof profile === 'string') {
    return (
      <main className="catalog-page">
        <SeoHead title={t('publicProfile.title')} noindex />
        <h1 className="catalog-page__title">{t('publicProfile.title')}</h1>
        <p className="catalog-page__status">{t(profile === 'failed' ? 'publicProfile.failed' : own ? 'publicProfile.ownEmpty' : 'publicProfile.none')}</p>
        {profile === 'failed' && <button type="button" className="catalog-readers__button" onClick={() => setAttempt((n) => n + 1)}>{t('common.retry')}</button>}
      </main>
    )
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(siteUrl(getLocalizedPath(`/profiles/${userId}`)))
      setCopied('publicProfile.copied')
    } catch {
      setCopied('publicProfile.copyFailed')
    }
  }

  const takeBack = async (bookId: string) => {
    setBusy(true)
    setFailed(false)
    try {
      await profilesApi.unpublish(bookId)
      const books = profile.books.filter((b) => b.bookId !== bookId)
      setProfile(books.length ? { ...profile, books } : 'none')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="catalog-page">
      <SeoHead title={profile.name} noindex />
      <header className="public-profile__head">
        <ReaderAvatar name={profile.name} avatarUrl={profile.avatarUrl} />
        <h1 className="catalog-page__title">{profile.name}</h1>
      </header>
      {own ? (
        <>
          <p className="catalog-page__status">{t('publicProfile.own')}</p>
          <button type="button" className="catalog-readers__button" onClick={() => void copyLink()}>{t('publicProfile.copyLink')}</button>
          <p className="catalog-page__status" role="status">{copied ? t(copied) : ''}</p>
        </>
      ) : <Connect key={userId} userId={userId} name={profile.name} />}
      <h2 className="catalog-readers__title">{t('publicProfile.books')}</h2>
      <ul className="catalog-results">
        {profile.books.map((b) => (
          <li key={b.bookId}>
            <div className="catalog-book">
              <PublishedCover src={profilesApi.publishedCoverUrl(userId, b)} title={b.title} />
              <span className="catalog-book__text">
                <span className="catalog-book__title">{b.title}</span>
                {b.author && <span className="catalog-book__author">{b.author}</span>}
              </span>
            </div>
            {own && (
              <button type="button" className="catalog-readers__button" disabled={busy} aria-label={t('publicProfile.takeBackName', { title: b.title })} onClick={() => void takeBack(b.bookId)}>
                {t('publicProfile.takeBack')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {failed && <p className="catalog-page__status" role="alert">{t('publicProfile.failed')}</p>}
    </main>
  )
}
