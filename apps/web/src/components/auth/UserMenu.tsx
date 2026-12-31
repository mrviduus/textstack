import { capabilitiesFor } from '@textstack/shared'
import { useState, useRef, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { ProfileModal } from './ProfileModal'
import { GuestDeleteDialog } from './GuestDeleteDialog'
import { FeedbackDialog } from '../FeedbackDialog'
import { useTranslation } from '../../hooks/useTranslation'
import { useOnline } from '../../hooks/useOnline'
import { getUserInitials } from '../../lib/userInitials'
import { LocalizedLink } from '../LocalizedLink'
import { useWaiting } from '../TabBar'

export function UserMenu() {
  const { user, logout, openAuthModal } = useAuth()
  const { t } = useTranslation()
  const online = useOnline()
  // The tab bar asks (it is mounted at every width); here the same count, for a computer.
  const waiting = useWaiting(user?.id ?? null)
  const [open, setOpen] = useState(false)
  // A photo that does not load shows the initials, not a broken image (#1857).
  const [avatarFailed, setAvatarFailed] = useState<string | null>(null)
  const [showProfile, setShowProfile] = useState(false)
  const [showGuestDelete, setShowGuestDelete] = useState(false)
  const [showFeedback, setShowFeedback] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  // A link in the profile dialog opens a page: the dialog must not stay over it.
  const { pathname } = useLocation()
  useEffect(() => setShowProfile(false), [pathname])

  // Close on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }

    if (open) {
      document.addEventListener('click', handleClick)
      return () => document.removeEventListener('click', handleClick)
    }
  }, [open])

  if (!user) return null

  const { isGuest, isAccount } = capabilitiesFor(user)
  const displayName = isGuest ? (user.name || t('guest.name')) : (user.name || 'User')
  // A guest's email is synthetic (guest-<hex>@guest.local) — never show it.
  const displaySubtitle = isGuest ? t('userMenu.anonymousReader') : user.email
  const tooltip = displayName
  const initials = getUserInitials(user)

  const avatarSrc = user.picture?.startsWith('http')
    ? user.picture
    : user.picture ? `/storage/${user.picture}` : null

  return (
    <>
      <div className="user-menu" ref={menuRef}>
        <button
          className="user-menu__trigger"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-haspopup="true"
          title={tooltip}
          aria-label={tooltip}
          aria-description={waiting.words}
        >
          {avatarSrc && avatarSrc !== avatarFailed ? (
            <img src={avatarSrc} alt="" className="user-menu__avatar-img" referrerPolicy="no-referrer" onError={() => setAvatarFailed(avatarSrc)} />
          ) : (
            <span className="user-menu__avatar">{initials}</span>
          )}
          <span
            className={`user-menu__status-dot${online ? ' user-menu__status-dot--online' : ''}`}
            title={online ? 'Online' : 'Offline'}
            aria-label={online ? 'Online' : 'Offline'}
          />
          {waiting.count > 0 && <span className="user-menu__badge" aria-hidden="true">{waiting.count}</span>}
        </button>

        {open && (
          <div className="user-menu__dropdown">
            <div className="user-menu__info">
              <span className="user-menu__name">{displayName}</span>
              <span className="user-menu__email">{displaySubtitle}</span>
            </div>
            <hr className="user-menu__divider" />
            {isGuest && (
              <>
                <button
                  className="user-menu__item user-menu__item--primary"
                  onClick={() => { setOpen(false); openAuthModal('register') }}
                >
                  {t('guest.createAccount')}
                </button>
                <button
                  className="user-menu__item"
                  onClick={() => { setOpen(false); openAuthModal('login') }}
                >
                  {t('guest.cardSignIn')}
                </button>
                <hr className="user-menu__divider" />
              </>
            )}
            {/* #1962: Vocabulary left the header for here (the phone has it in Profile). */}
            <LocalizedLink to="/vocabulary" className="user-menu__item" onClick={() => setOpen(false)}>
              {t('nav.vocabulary')}
            </LocalizedLink>
            <button
              className="user-menu__item"
              onClick={() => { setOpen(false); setShowProfile(true) }}
            >
              Edit profile
              {waiting.count > 0 && <span className="user-menu__badge user-menu__badge--item" aria-hidden="true">{waiting.count}</span>}
            </button>
            {isAccount && (
              <button
                className="user-menu__item"
                onClick={() => { setOpen(false); setShowFeedback(true) }}
              >
                {t('profile.feedback.label')}
              </button>
            )}
            <hr className="user-menu__divider" />
            {isGuest ? (
              // A guest has no credentials to come back with — "sign out" would orphan the row.
              // The honest action is deleting it, behind a confirm.
              <button
                className="user-menu__item user-menu__item--danger"
                onClick={() => { setOpen(false); setShowGuestDelete(true) }}
              >
                {t('guest.deleteData')}
              </button>
            ) : (
              <button
                className="user-menu__item user-menu__item--danger"
                onClick={() => {
                  setOpen(false)
                  logout()
                }}
              >
                Sign out
              </button>
            )}
          </div>
        )}
      </div>
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
      {showGuestDelete && <GuestDeleteDialog onClose={() => setShowGuestDelete(false)} />}
      {showFeedback && <FeedbackDialog onClose={() => setShowFeedback(false)} />}
    </>
  )
}
