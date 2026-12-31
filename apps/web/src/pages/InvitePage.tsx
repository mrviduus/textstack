import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ApiError, friendsApi, type Friend } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useTranslation } from '../hooks/useTranslation'
import { LocalizedLink } from '../components/LocalizedLink'
import { SeoHead } from '../components/SeoHead'
import { Connect } from '../components/friends/Connect'
import { ReaderAvatar } from '../components/friends/ReaderAvatar'

/**
 * The page behind an invite link (ADR-036), `/invite#<code>`: who invites, and "Connect". It needs no sign-in, and it
 * shows no book. A link that is off and a link that never was look the same.
 */
export function InvitePage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const code = useLocation().hash.slice(1)
  const [from, setFrom] = useState<Friend | 'none' | 'failed' | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setFrom(null)
    if (!code) { setFrom('none'); return }
    friendsApi.getInviter(code).then(
      (f) => { if (live) setFrom(f) },
      (e) => { if (live) setFrom(e instanceof ApiError && (e.status === 404 || e.status === 400) ? 'none' : 'failed') },
    )
    return () => { live = false }
  }, [code, attempt])

  const title = <SeoHead title={t('invite.title')} noindex />
  if (from === null) return <main className="catalog-page">{title}</main>
  if (typeof from === 'string') {
    return (
      <main className="catalog-page">
        {title}
        <h1 className="catalog-page__title">{t('invite.title')}</h1>
        <p className="catalog-page__status">{t(from === 'failed' ? 'invite.failed' : 'invite.none')}</p>
        {from === 'failed'
          ? <button type="button" className="catalog-readers__button" onClick={() => setAttempt((n) => n + 1)}>{t('common.retry')}</button>
          : <LocalizedLink to="/library" className="profile-page__link">{t('invite.library')}</LocalizedLink>}
      </main>
    )
  }
  return (
    <main className="catalog-page">
      {title}
      <header className="public-profile__head">
        <ReaderAvatar name={from.name} avatarUrl={from.avatarUrl} />
        <h1 className="catalog-page__title">{t('invite.from', { name: from.name })}</h1>
      </header>
      <p className="catalog-page__status">{t('invite.text')}</p>
      {user?.id === from.userId
        ? <p className="catalog-page__status">{t('invite.own')}</p>
        : <Connect key={from.userId} userId={from.userId} name={from.name} inviteCode={code} />}
    </main>
  )
}
