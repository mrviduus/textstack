import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { capabilitiesFor, friendsApi } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useDataChange } from '../lib/dataEvents'
import { useLanguage } from '../context/LanguageContext'
import { useTranslation } from '../hooks/useTranslation'
import { platform } from '../platform'
import { LocalizedLink } from './LocalizedLink'
import { openUpload } from '../lib/openUpload'

const PHONE = '(max-width: 640px)'

/**
 * The last count of the friend requests that wait, and its account. It lives in the module, so a new tab bar
 * (after the reading screen, which has none) shows it with no new call.
 */
let cached: { userId: string; count: number } | null = null

/** How often the open app asks for new friend requests (#1796): a request that comes shows without a tap. */
export const FRIEND_REQUESTS_POLL_MS = 30_000

/**
 * The friend requests that wait (#1771), for the badge of the Profile tab. A friends call happens when the account
 * changes, when the Profile tab opens (so the count follows the profile), on each 'friends' event (a decision),
 * when the app comes back to the screen, and every {@link FRIEND_REQUESTS_POLL_MS} while it is on the screen (#1796).
 * Only for an account. Offline the count stays as it was, with no error.
 */
function useFriendRequestCount(onProfile: boolean): number {
  const { user } = useAuth()
  const userId = capabilitiesFor(user).canUseFriends && user ? user.id : null
  const [count, setCount] = useState(() => (cached && cached.userId === userId ? cached.count : 0))
  const current = useRef(userId)
  current.current = userId

  const refresh = useCallback(() => {
    if (!userId) { cached = null; setCount(0); return }
    friendsApi.getFriends().then((s) => {
      cached = { userId, count: s.incoming.length }
      // An answer for an account that left in the meantime changes nothing on the screen.
      if (current.current === userId) setCount(s.incoming.length)
    }, () => {})
  }, [userId])
  useDataChange('friends', refresh)
  useEffect(() => {
    if (!userId) return
    const visible = () => document.visibilityState === 'visible'
    const onVisibility = () => { if (visible()) refresh() }
    const timer = setInterval(() => { if (visible()) refresh() }, FRIEND_REQUESTS_POLL_MS)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [userId, refresh])
  useEffect(() => {
    // First the count of this account (its cache, or 0), so another account's badge never shows, also when the
    // call fails.
    setCount(cached && cached.userId === userId ? cached.count : 0)
    if (onProfile || !userId || cached?.userId !== userId) refresh()
  }, [userId, onProfile, refresh])
  return count
}

/**
 * The phone's bottom navigation: Library, add a book, Vocabulary, Profile. It shows on a phone-width screen,
 * and at every width in the Android app (a tablet has no other way to the pages with no session). While it
 * shows, `html.has-tab-bar` lets styles/app-shell.css draw it, make room for it and hide the header's copies
 * of the same actions.
 */
export function TabBar() {
  const { getLocalizedPath } = useLanguage()
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const requests = useFriendRequestCount(`${pathname}/`.startsWith(getLocalizedPath('/profile')))

  useEffect(() => {
    const phone = window.matchMedia?.(PHONE)
    const apply = () => document.documentElement.classList.toggle('has-tab-bar', platform.appShell || !!phone?.matches)
    apply()
    phone?.addEventListener('change', apply)
    return () => {
      phone?.removeEventListener('change', apply)
      document.documentElement.classList.remove('has-tab-bar')
    }
  }, [])

  const tab = (to: string, icon: string, label: string, badge = 0) => {
    // A localized path ends with a slash; the address may not.
    const active = `${pathname}/`.startsWith(getLocalizedPath(to))
    return (
      <LocalizedLink
        to={to}
        className={`tab-bar__tab${active ? ' tab-bar__tab--active' : ''}`}
        aria-current={active ? 'page' : undefined}
        // The name of the tab stays the label; a screen reader says the count as the description.
        aria-description={badge ? t('nav.friendRequests', { count: badge }) : undefined}
      >
        <span className="tab-bar__icon">
          <span className="material-icons-outlined" aria-hidden="true">{icon}</span>
          {badge > 0 && <span className="tab-bar__badge" aria-hidden="true">{badge}</span>}
        </span>
        <span className="tab-bar__label">{label}</span>
      </LocalizedLink>
    )
  }

  return (
    <>
      <nav className="tab-bar" aria-label={t('nav.tabs')}>
        {tab('/library', 'library_books', t('nav.library'))}
        <button
          type="button"
          className="tab-bar__add"
          aria-label={t('upload.button')}
          // No session: the upload dialog starts a guest one first.
          onClick={openUpload}
        >
          <span className="material-icons-outlined" aria-hidden="true">add</span>
        </button>
        {tab('/vocabulary', 'school', t('nav.vocabulary'))}
        {tab('/profile', 'person', t('nav.profile'), requests)}
      </nav>
    </>
  )
}
