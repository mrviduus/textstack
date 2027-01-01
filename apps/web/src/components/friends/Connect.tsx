import { useEffect, useRef, useState } from 'react'
import { ApiError, capabilitiesFor, friendsApi } from '@textstack/shared'
import { useAuth } from '../../context/AuthContext'
import { useTranslation } from '../../hooks/useTranslation'
import { emitDataChange, useDataChange } from '../../lib/dataEvents'
import { platform } from '../../platform'
import { LocalizedLink } from '../LocalizedLink'
import { ReaderSafety } from './ReaderSafety'

type Relation = 'none' | 'friend' | 'requested' | 'asked' | 'blocked'

/**
 * "Connect", on a public profile (ADR-041) and behind an invite link (`inviteCode`, ADR-036): a friend request that
 * names no book, so it shares nothing. A visitor with no account gets the way to one, and the request goes by itself
 * after that. When the other reader asked first, their request may name a book, so the answer is on the profile, where
 * its text is. `label`: other words on the button (the founder's welcome).
 */
export function Connect({ userId, name, inviteCode, label }: { userId: string; name: string; inviteCode?: string; label?: string }) {
  const { t } = useTranslation()
  const { user, isLoading, openAuthModal } = useAuth()
  const { canUseFriends } = capabilitiesFor(user)
  const [relation, setRelation] = useState<Relation | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  /** The visitor tapped Connect with no account: the request waits for the sign-up. */
  const wanted = useRef(false)

  const connect = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const status = await friendsApi.sendRequest(userId, null, null, undefined, false, inviteCode)
      platform.push?.ask()
      setRelation(status === 'accepted' ? 'friend' : 'requested')
      if (status === 'accepted') emitDataChange('friends')
    } catch (e) {
      // 409: they accepted in the meantime.
      if (e instanceof ApiError && e.status === 409) setRelation('friend')
      else setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const load = () => {
    if (!canUseFriends) return
    friendsApi.getFriends().then((s) => {
      const now: Relation = s.blocked?.some((b) => b.userId === userId) ? 'blocked'
        : s.friends.some((f) => f.userId === userId) ? 'friend'
        : s.incoming.some((r) => r.fromUserId === userId) ? 'asked'
          : s.outgoing.some((r) => r.toUserId === userId) ? 'requested' : 'none'
      setRelation(now)
      if (now === 'none' && wanted.current) void connect()
      wanted.current = false
    }, () => setFailed(true))
  }
  // Another reader signed in: ask again who they are to each other.
  useEffect(() => {
    setRelation(null)
    setFailed(false)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is new on every render
  }, [canUseFriends, user?.id])
  useDataChange('friends', load)

  if (!canUseFriends) {
    return isLoading ? null : (
      <div className="public-profile__connect">
        <button type="button" className="catalog-readers__button" onClick={() => { wanted.current = true; openAuthModal('register') }}>{t('publicProfile.connectGuest')}</button>
      </div>
    )
  }

  return (
    <div className="public-profile__connect">
      {relation === 'none' && (
        <>
          <button type="button" className="catalog-readers__button" disabled={busy} aria-label={label ?? t('publicProfile.connectName', { name })} onClick={() => void connect()}>{label ?? t('publicProfile.connect')}</button>
          <p className="who-can-read__note">{label ? t('messages.addWhy') : t('publicProfile.connectWhy')}</p>
        </>
      )}
      {relation === 'asked' && <LocalizedLink to="/profile" className="profile-page__link">{t('publicProfile.asked', { name })}</LocalizedLink>}
      {relation === 'blocked' && <LocalizedLink to="/profile" className="profile-page__link">{t('safety.youBlocked', { name })}</LocalizedLink>}
      {/* Not in the founder's welcome (`label`): it is a message of TextStack, not a reader the visitor met. */}
      {relation && relation !== 'blocked' && !label && <ReaderSafety userId={userId} name={name} />}
      <p className="catalog-readers__state" role="status">
        {relation === 'friend' ? t('catalog.readers.friend') : relation === 'requested' ? t('catalog.readers.requested') : ''}
      </p>
      {relation === 'requested' && inviteCode && <p className="who-can-read__note">{t('invite.sent', { name })}</p>}
      {inviteCode && (relation === 'requested' || relation === 'friend') && <LocalizedLink to="/library" className="profile-page__link">{t('invite.library')}</LocalizedLink>}
      {failed && <p className="catalog-page__status" role="alert">{t('publicProfile.failed')}</p>}
    </div>
  )
}
