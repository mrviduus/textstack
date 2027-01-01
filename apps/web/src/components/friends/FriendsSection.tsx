import { useEffect, useId, useState } from 'react'
import { friendsApi, type FriendsState } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { emitDataChange, emitDataChanges, useDataChange } from '../../lib/dataEvents'
import { platform } from '../../platform'
import { useAuth } from '../../context/AuthContext'
import { LocalizedLink } from '../LocalizedLink'
import { DiscoverableSwitch } from './DiscoverableSwitch'
import { InviteFriend } from './InviteFriend'
import { Messages } from './Messages'
import { ReaderAvatar } from './ReaderAvatar'
import { ReaderSafety } from './ReaderSafety'

/**
 * The profile's "Friends" part (#1758, #1771), for an account: the switch "Show me on book cards", the friend
 * requests that wait, with [Accept] [Decline], and the friends list, each with [Remove] and one question before it, and the blocked readers with [Unblock]. Hidden when the API does not answer.
 */
export function FriendsSection() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [state, setState] = useState<FriendsState | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // What the last accept did with the book (#1798): one line under the list.
  const [shared, setShared] = useState<string | null>(null)
  /** The friend whose Remove was tapped: the row asks first. */
  const [removing, setRemoving] = useState<string | null>(null)
  const titleId = useId()

  const reload = () => {
    friendsApi.getFriends().then((s) => {
      setState(s)
      // A reader shown on book cards gets requests: one who turned it on before pushes came is asked here (#1796).
      if (s.discoverable) platform.push?.ask()
    }, () => {})
  }
  useEffect(reload, [])
  // A decision here, in another friends section or on a book card: ask the API again.
  useDataChange('friends', reload)

  if (!state) return null

  // The decided request leaves the list at once, so nobody taps it twice. After the call, the event makes every
  // friends view ask again: this section, the badge of the Profile tab, and any other section on the screen. The
  // reload corrects the lists: it adds the new friend, and it brings the request back when the call failed.
  const decide = async (id: string, decision: 'friends' | 'cancel') => {
    const request = state.incoming.find((r) => r.id === id)
    setBusy(true)
    setFailed(false)
    setShared(null)
    setState((s) => s && { ...s, incoming: s.incoming.filter((r) => r.id !== id) })
    try {
      const share = await friendsApi.decide(id, decision)
      // An answer to a request is a friend action: the app asks for pushes (#1796).
      platform.push?.ask()
      const words = { name: request?.fromName || t('profile.friends.someone'), title: request?.bookTitle ?? '' }
      if (share === 'shared') setShared(t('profile.friends.shared', words))
      else if (share === 'limit') setShared(t('profile.friends.shareLimit', words))
      else if (share === 'no_content') setShared(t('profile.friends.shareNoContent', words))
      // An accepted request for a book that shared nothing (the book is gone): say so.
      else if (decision === 'friends' && request?.bookTitle) setShared(t('profile.friends.notShared', words))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
      emitDataChange('friends')
    }
  }

  const remove = async (userId: string) => {
    setBusy(true)
    setFailed(false)
    setShared(null)
    try {
      await friendsApi.removeFriend(userId)
      setRemoving(null)
      setState((s) => s && { ...s, friends: s.friends.filter((f) => f.userId !== userId) })
      // The books of that friend go from the library too.
      emitDataChanges(['friends', 'user-books', 'shelves'])
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const unblock = async (userId: string) => {
    setBusy(true)
    setFailed(false)
    try {
      await friendsApi.unblockReader(userId)
      emitDataChange('friends')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (<>
    {state.messages && <Messages messages={state.messages} />}
    <section className="profile-friends" aria-labelledby={titleId}>
      <h2 id={titleId} className="profile-modal__title">{t('profile.friends.title')}</h2>
      <div className="profile-page__rows">
        <InviteFriend />
        <DiscoverableSwitch value={state.discoverable} onChange={(discoverable) => setState((s) => s && { ...s, discoverable })} />
        {user && (
          <LocalizedLink to={`/profiles/${user.id}`} className="profile-page__row">
            <span className="material-icons-outlined" aria-hidden="true">public</span>
            <span className="profile-page__row-label">{t('publicProfile.title')}</span>
            <span className="material-icons-outlined profile-page__chevron" aria-hidden="true">chevron_right</span>
          </LocalizedLink>
        )}

        {state.incoming.length > 0 && (
          <section aria-label={t('profile.friends.requests')}>
            <h3 className="profile-page__group">{t('profile.friends.requests')}</h3>
            {state.incoming.map((r) => (
              <div key={r.id} className="profile-page__row friend-request">
                <ReaderAvatar name={r.fromName} avatarUrl={r.fromAvatarUrl} />
                <span className="profile-page__row-label">
                  {r.bookTitle
                    ? t('profile.friends.wantsToRead', { name: r.fromName, title: r.bookTitle })
                    : t('profile.friends.wantsFriends', { name: r.fromName })}
                  <span id={`${titleId}-${r.id}`} className="profile-page__row-sub">
                    {r.bookTitle
                      ? t('profile.friends.acceptShares', { name: r.fromName, title: r.bookTitle })
                      : t('profile.friends.acceptFriends')}
                  </span>
                </span>
                <ReaderSafety userId={r.fromUserId} name={r.fromName} />
                <button type="button" className="profile-page__chip active" disabled={busy} aria-label={t('profile.friends.acceptName', { name: r.fromName })} aria-describedby={`${titleId}-${r.id}`} onClick={() => void decide(r.id, 'friends')}>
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
            {removing === f.userId ? (
              <>
                <span id={`${titleId}-${f.userId}`} className="profile-page__row-label">
                  {t('profile.friends.removeAsk', { name: f.name })}
                  <span className="profile-page__row-sub">{t('profile.friends.removeWhy')}</span>
                </span>
                <button type="button" className="profile-page__chip active" autoFocus disabled={busy} aria-describedby={`${titleId}-${f.userId}`} onClick={() => void remove(f.userId)}>
                  {t('profile.friends.remove')}
                </button>
                <button type="button" className="profile-page__chip" disabled={busy} onClick={() => setRemoving(null)}>
                  {t('common.cancel')}
                </button>
              </>
            ) : (
              <>
                <span className="profile-page__row-label">{f.name}</span>
                <button type="button" className="profile-page__chip" disabled={busy} aria-label={t('profile.friends.removeName', { name: f.name })} onClick={() => { setFailed(false); setRemoving(f.userId) }}>
                  {t('profile.friends.remove')}
                </button>
                <ReaderSafety userId={f.userId} name={f.name} />
              </>
            )}
          </div>
        ))}
        {!!state.blocked?.length && (
          <section aria-label={t('safety.blocked')}>
            <h3 className="profile-page__group">{t('safety.blocked')}</h3>
            {state.blocked.map((b) => (
              <div key={b.userId} className="profile-page__row">
                <ReaderAvatar name={b.name} avatarUrl={b.avatarUrl} />
                <span className="profile-page__row-label">{b.name}</span>
                <button type="button" className="profile-page__chip" disabled={busy} aria-label={t('safety.unblockName', { name: b.name })} onClick={() => void unblock(b.userId)}>
                  {t('safety.unblock')}
                </button>
              </div>
            ))}
          </section>
        )}
        {/* Always there, so a screen reader announces the text when it comes. */}
        <p role="status">{shared ?? ''}</p>
        {failed && <p className="profile-modal__error" role="alert">{t('profile.friends.failed')}</p>}
      </div>
    </section>
  </>)
}
