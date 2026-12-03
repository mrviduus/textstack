import { useEffect, useState } from 'react'
import { friendsApi, getStorageUrl, type FriendsState } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'

/** A reader's photo, or the first letter of the name. */
export function ReaderAvatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const src = getStorageUrl(avatarUrl)
  return src
    ? <img className="reader-avatar" src={src} alt="" />
    : <span className="reader-avatar reader-avatar--empty" aria-hidden="true">{name.trim()[0]?.toUpperCase() ?? '?'}</span>
}

/**
 * The profile's friends part (#1758), for an account: the switch "Show me on book cards" (off by default), the
 * friend requests that wait, with [Friends] [Cancel], and the friends list. Hidden when the API does not answer.
 */
export function FriendsSection() {
  const { t } = useTranslation()
  const [state, setState] = useState<FriendsState | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    friendsApi.getFriends().then(setState, () => {})
  }, [])

  if (!state) return null

  const act = async (action: () => Promise<void>) => {
    setBusy(true)
    setFailed(false)
    try { await action() } catch { setFailed(true) } finally { setBusy(false) }
  }
  const toggle = () => act(async () => {
    await friendsApi.setDiscoverable(!state.discoverable)
    setState({ ...state, discoverable: !state.discoverable })
  })
  // After a decision, both lists can change: ask the API again.
  const decide = (id: string, decision: 'friends' | 'cancel') => act(async () => {
    await friendsApi.decide(id, decision)
    setState(await friendsApi.getFriends())
  })

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={state.discoverable}
        aria-label={t('profile.friends.discoverable')}
        className="profile-page__row"
        disabled={busy}
        onClick={() => void toggle()}
      >
        <span className="material-icons-outlined" aria-hidden="true">visibility</span>
        <span className="profile-page__row-label">
          {t('profile.friends.discoverable')}
          <span className="profile-page__row-sub">{t('profile.friends.discoverableWhy')}</span>
        </span>
        <span className={`profile-page__switch${state.discoverable ? ' active' : ''}`} aria-hidden="true" />
      </button>

      {state.incoming.length > 0 && (
        <section aria-label={t('profile.friends.requests')}>
          <h3 className="profile-page__group">{t('profile.friends.requests')}</h3>
          {state.incoming.map((r) => (
            <div key={r.id} className="profile-page__row">
              <ReaderAvatar name={r.fromName} avatarUrl={r.fromAvatarUrl} />
              <span className="profile-page__row-label">
                {r.bookTitle
                  ? t('profile.friends.wantsToRead', { name: r.fromName, title: r.bookTitle })
                  : t('profile.friends.wantsFriends', { name: r.fromName })}
              </span>
              <button type="button" className="profile-page__chip active" disabled={busy} aria-label={t('profile.friends.acceptName', { name: r.fromName })} onClick={() => void decide(r.id, 'friends')}>
                {t('profile.friends.accept')}
              </button>
              <button type="button" className="profile-page__chip" disabled={busy} aria-label={t('profile.friends.declineName', { name: r.fromName })} onClick={() => void decide(r.id, 'cancel')}>
                {t('profile.friends.decline')}
              </button>
            </div>
          ))}
        </section>
      )}

      {state.friends.length > 0 && (
        <section aria-label={t('profile.friends.title')}>
          <h3 className="profile-page__group">{t('profile.friends.title')}</h3>
          {state.friends.map((f) => (
            <div key={f.userId} className="profile-page__row">
              <ReaderAvatar name={f.name} avatarUrl={f.avatarUrl} />
              <span className="profile-page__row-label">{f.name}</span>
            </div>
          ))}
        </section>
      )}
      {failed && <p className="profile-modal__error" role="alert">{t('profile.friends.failed')}</p>}
    </>
  )
}
