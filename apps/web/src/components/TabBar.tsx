import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { capabilitiesFor, friendsApi, unreadMessages, type IncomingFriendRequest } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { emitDataChange, useDataChange } from '../lib/dataEvents'
import { useLanguage } from '../context/LanguageContext'
import { useTranslation } from '../hooks/useTranslation'
import { platform } from '../platform'
import { LocalizedLink } from './LocalizedLink'
import { Toast } from './Toast'
import { openUpload } from '../lib/openUpload'

const PHONE = '(max-width: 640px)'

/**
 * What waits on the profile: the friend requests, and the messages not opened (story 19), with the account and the time
 * of the answer. It lives in the module, so a new tab bar (after the reading screen, which has none) shows it with no
 * new call while it is fresh, and the menu of the web header shows the same count.
 */
interface Waiting { userId: string; requests: number; messages: number; at: number }
let cached: Waiting | null = null
const listeners = new Set<() => void>()
const setCached = (next: Waiting | null) => { cached = next; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** What waits for this account, as one number and in words for a screen reader. Another account's count never shows. */
export function useWaiting(userId: string | null): { count: number; words: string | undefined } {
  const { t } = useTranslation()
  const w = useSyncExternalStore(subscribe, () => (cached && cached.userId === userId ? cached : null))
  const words = [
    w?.requests ? t('nav.friendRequests', { count: w.requests }) : '',
    w?.messages ? t('nav.newMessages', { count: w.messages }) : '',
  ].filter(Boolean).join('. ')
  return { count: (w?.requests ?? 0) + (w?.messages ?? 0), words: words || undefined }
}
/** The number of the last friends call: an older answer that comes later changes nothing. */
let latestCall = 0
/**
 * The ids of the friend requests this app has already seen, and their account (#1796). The first answer for an
 * account only fills it: a request that waited before the app opened gets the badge, not a notice.
 */
let seen: { userId: string; ids: Set<string> } | null = null

/** How long the notice of a new friend request stays on the screen. */
const NOTICE_MS = 8000

/** How often the open app asks for new friend requests (#1796): a request that comes shows without a tap. */
export const FRIEND_REQUESTS_POLL_MS = 30_000

/**
 * The friend requests and messages that wait (#1771), for the badge of the Profile tab. A friends call happens when the account
 * changes, when the Profile tab opens (so the count follows the profile), on each 'friends' event (a decision),
 * when the app comes back to the screen, and every {@link FRIEND_REQUESTS_POLL_MS} while the tab bar is on the
 * screen (#1796). A count that such a call changes is a 'friends' event, so an open friends list loads the request
 * too. Only for an account. Offline the count stays as it was, with no error.
 */
function useFriendRequests(onProfile: boolean): { userId: string | null; fresh: IncomingFriendRequest[]; clearFresh: () => void } {
  const { user } = useAuth()
  const userId = capabilitiesFor(user).canUseFriends && user ? user.id : null
  const [fresh, setFresh] = useState<IncomingFriendRequest[]>([])
  const current = useRef(userId)
  current.current = userId
  const onProfileNow = useRef(onProfile)
  onProfileNow.current = onProfile

  /** `announce`: a count changed by this call (not by a decision here) is news for the other friends views. */
  const refresh = useCallback((announce = false) => {
    if (!userId) { setCached(null); return }
    const call = ++latestCall
    friendsApi.getFriends().then((s) => {
      if (call !== latestCall) return
      const before = cached?.userId === userId ? cached : null
      const messages = unreadMessages(s)
      setCached({ userId, requests: s.incoming.length, messages, at: Date.now() })
      // An answer for an account that left in the meantime changes nothing on the screen.
      if (current.current !== userId) return
      // New since this app last looked: a notice, except on the profile, which lists the requests itself.
      const known = seen?.userId === userId ? seen.ids : null
      seen = { userId, ids: new Set([...(known ?? []), ...s.incoming.map((r) => r.id)]) }
      const news = known ? s.incoming.filter((r) => !known.has(r.id)) : []
      // The notice belongs to the tab bar: none on a wide website, where the tab bar does not show.
      const tabBarShown = document.documentElement.classList.contains('has-tab-bar')
      // Added to a notice on the screen, so two requests that come close together both count.
      if (news.length > 0 && !onProfileNow.current && tabBarShown) setFresh((prev) => [...prev, ...news])
      if (announce && before && (before.requests !== s.incoming.length || before.messages !== messages)) emitDataChange('friends')
    }, () => {})
  }, [userId])
  useDataChange('friends', () => refresh())
  useEffect(() => {
    if (!userId) return
    // The badge shows only with the tab bar: a wide website polls for nothing (#1796).
    const shown = () => document.visibilityState === 'visible' && document.documentElement.classList.contains('has-tab-bar')
    const onVisibility = () => { if (shown()) refresh(true) }
    const timer = setInterval(() => { if (shown()) refresh(true) }, FRIEND_REQUESTS_POLL_MS)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [userId, refresh])
  useEffect(() => {
    // The profile lists the requests itself: a notice on the screen goes when it opens.
    if (onProfile) setFresh([])
    const stale = !cached || cached.userId !== userId || Date.now() - cached.at >= FRIEND_REQUESTS_POLL_MS
    if (onProfile || !userId || stale) refresh()
  }, [userId, onProfile, refresh])
  return { userId, fresh, clearFresh: useCallback(() => setFresh([]), []) }
}

/**
 * The phone's bottom navigation: Library, add a book, Profile (Vocabulary is in Profile, #1962). It shows on a phone-width screen,
 * and at every width in the Android app (a tablet has no other way to the pages with no session). While it
 * shows, `html.has-tab-bar` lets styles/app-shell.css draw it, make room for it and hide the header's copies
 * of the same actions.
 */
export function TabBar() {
  const { getLocalizedPath } = useLanguage()
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { userId, fresh, clearFresh } = useFriendRequests(`${pathname}/`.startsWith(getLocalizedPath('/profile')))
  const waiting = useWaiting(userId)
  const notice = fresh.length === 1
    ? (fresh[0].bookTitle
      ? t('profile.friends.wantsToRead', { name: fresh[0].fromName || t('profile.friends.someone'), title: fresh[0].bookTitle })
      : t('profile.friends.wantsFriends', { name: fresh[0].fromName || t('profile.friends.someone') }))
    : fresh.length > 1 ? t('nav.newFriendRequests', { count: fresh.length }) : null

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

  const tab = (to: string, icon: string, label: string, badge?: { count: number; words?: string }) => {
    // A localized path ends with a slash; the address may not.
    const active = `${pathname}/`.startsWith(getLocalizedPath(to))
    return (
      <LocalizedLink
        to={to}
        className={`tab-bar__tab${active ? ' tab-bar__tab--active' : ''}`}
        aria-current={active ? 'page' : undefined}
        // The name of the tab stays the label; a screen reader says the count as the description.
        aria-description={badge?.words}
      >
        <span className="tab-bar__icon">
          <span className="material-icons-outlined" aria-hidden="true">{icon}</span>
          {!!badge?.count && <span className="tab-bar__badge" aria-hidden="true">{badge.count}</span>}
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
        {tab('/profile', 'person', t('nav.profile'), waiting)}
      </nav>
      {notice && (
        <Toast
          key={fresh.map((r) => r.id).join()}
          message={notice}
          duration={NOTICE_MS}
          onClose={clearFresh}
          action={{ label: t('nav.openRequest'), onClick: () => navigate(getLocalizedPath('/profile')) }}
        />
      )}
    </>
  )
}
