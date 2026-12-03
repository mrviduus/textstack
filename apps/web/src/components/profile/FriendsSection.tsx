import { useEffect, useId, useState } from 'react'
import { friendsApi, getStorageUrl, type FriendsState } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { emitDataChange, useDataChange } from '../../lib/dataEvents'

/** A reader's photo, or the first letter of the name. */
export function ReaderAvatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const src = getStorageUrl(avatarUrl)
  return src
    ? <img className="reader-avatar" src={src} alt="" />
    : <span className="reader-avatar reader-avatar--empty" aria-hidden="true">{name.trim()[0]?.toUpperCase() ?? '?'}</span>
}

/**
 * The switch "Show me on book cards" (off by default). A tap saves it at once, with no Save. The profile shows it,
 * and so does an empty "Who reads this book" on a book card.
 */
export function DiscoverableSwitch({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const toggle = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await friendsApi.setDiscoverable(!value)
      onChange(!value)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={value}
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
        <span className={`profile-page__switch${value ? ' active' : ''}`} aria-hidden="true" />
      </button>
      {failed && <p className="profile-modal__error" role="alert">{t('profile.friends.failed')}</p>}
    </>
  )
}

/**
 * The profile's "Friends" part (#1758, #1771), for an account: the switch "Show me on book cards", the friend
 * requests that wait, with [Accept] [Decline], and the friends list. Hidden when the API does not answer.
 */
export function FriendsSection() {
  const { t } = useTranslation()
  const [state, setState] = useState<FriendsState | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const titleId = useId()

  const reload = () => { friendsApi.getFriends().then(setState, () => {}) }
  useEffect(reload, [])
  // A decision here, in another friends section or on a book card: ask the API again.
  useDataChange('friends', reload)

  if (!state) return null

  // The decided request leaves the list at once, so nobody taps it twice. After the call, the event makes every
  // friends view ask again: this section, the badge of the Profile tab, and any other section on the screen. The
  // reload corrects the lists: it adds the new friend, and it brings the request back when the call failed.
  const decide = async (id: string, decision: 'friends' | 'cancel') => {
    setBusy(true)
    setFailed(false)
    setState((s) => s && { ...s, incoming: s.incoming.filter((r) => r.id !== id) })
    try {
      await friendsApi.decide(id, decision)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
      emitDataChange('friends')
    }
  }

  return (
    <section className="profile-friends" aria-labelledby={titleId}>
      <h2 id={titleId} className="profile-modal__title">{t('profile.friends.title')}</h2>
      <div className="profile-page__rows">
        <DiscoverableSwitch value={state.discoverable} onChange={(discoverable) => setState((s) => s && { ...s, discoverable })} />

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

        {/* The heading above names this list. */}
        {state.friends.map((f) => (
          <div key={f.userId} className="profile-page__row">
            <ReaderAvatar name={f.name} avatarUrl={f.avatarUrl} />
            <span className="profile-page__row-label">{f.name}</span>
          </div>
        ))}
        {failed && <p className="profile-modal__error" role="alert">{t('profile.friends.failed')}</p>}
      </div>
    </section>
  )
}
