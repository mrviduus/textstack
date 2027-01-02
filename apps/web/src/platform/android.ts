import type { Platform } from '.'
import { account } from './android/account'
import { startAppLinks } from './android/appLinks'
import { isTokenExpiring } from '@textstack/shared'
import { syncStore } from '../api/sync'
import { applyMergeMap } from '../lib/mergeMap'
import { APP_HEADERS, cachedAccessToken, freshAccessToken, getAccessToken, setupApi } from './android/api'
import { onBackButton, startBackButton } from './android/backButton'
import { google } from './android/google'
import { haptic } from './android/haptics'
import { clearImages, imageSrc } from './android/imageSrc'
import { installMove } from './android/installMove'
import { library, resetRetry, syncNow, syncSoon, syncStatus } from './android/library'
import { NetInfo } from './android/native'
import { withDeadline } from './android/deadline'
import { highlights, vocabulary } from './android/vocabulary'
import { startSyncProbe } from './android/syncClient'
import { edgeHandle, startSystemBars, statusBarHidden, systemTextMenu, underBars } from './android/systemBars'
import { vocabReminder } from './android/vocabReminder'
import { startPush } from './android/push'
import { startShare } from './android/share'
import { appBuild } from './android/appBuild'
import { appUpdate } from './android/appUpdate'
import { startLiveUpdate } from './android/liveUpdate'
import { keepAwake } from './keepAwake'

// The shared API client in bearer mode, on load (`web.ts` sets cookie mode the same way).
setupApi()
// The token cache filled at once, so the first synchronous `fetchInit` of a stored session carries it.
void getAccessToken().catch(() => {})
// A library pass when the network comes back (#1598): once, not at each of the repeated "connected" events (#1861).
let online: boolean | null = null
NetInfo.addEventListener((s) => {
  if (s.isConnected && online !== true) {
    resetRetry()
    syncSoon()
  }
  online = s.isConnected
})
// The app shown again: a full pass, with every failed change tried again (the old "Sync now"). The app hidden: the
// reader's save of its last page, then the pushes at once, before Android stops the app (#1861).
// Capacitor's `pause` and `resume`: this WebView never sends `visibilitychange`, and `appStateChange` comes only at the
// activity's stop, a second or more later.
let active = true
// #1989: a note kept when Android stopped the app goes to the device (and from there to the server) at start.
void import('./android/readerSync').then((m) => m.recoverDrafts()).catch((e) => console.warn('[v2] kept notes not recovered:', e))

/** `platform.onAppHidden`: the reader's save of its last page, before the push. */
const onHidden = new Set<() => void>()
void import('@capacitor/app').then(({ App }) => {
  void App.addListener('pause', () => {
    active = false
    resetRetry(true)
    // A handler that throws never holds back the push.
    for (const h of onHidden) {
      try { h() } catch (e) { console.warn('[app] a save on hide failed:', e) }
    }
    syncSoon(false, true)
  })
  void App.addListener('resume', () => {
    active = true
    syncSoon(true)
  })
})
// The app stays on the screen: a pass now and then pulls what changed on the other devices (#1861).
const PULL_EVERY_MS = 2 * 60_000
setInterval(() => { if (active && online !== false) syncSoon() }, PULL_EVERY_MS)

// Back goes one step back (or leaves the app) from the start, before any sheet opens.
startBackButton()
// The status and navigation bars take the page's colour, now and at every change of theme.
startSystemBars()
// The system's share for the screens that use `navigator.share`.
startShare()

/** The Android shell (ADR-035): a local SQLite library, device files, bearer tokens. */
export const platform: Platform = {
  transport: {
    // Synchronous (a `pagehide` write uses it), so the token is the cached copy; never throws. A copy close to
    // expiry is refreshed in the background, so the next call carries a good one (no caller retries a 401).
    fetchInit: () => {
      const token = cachedAccessToken()
      if (token && isTokenExpiring(token)) void freshAccessToken().catch(() => {})
      return { headers: { ...APP_HEADERS, ...(token ? { Authorization: `Bearer ${token}` } : {}) } }
    },
  },
  account,
  session: {
    // The V2 probe once a user is set (the Expo AuthContext's userId effect), then a library pass.
    // A session's first pass retries what an earlier one stopped (`retryFailed`).
    userSet: () => {
      void startSyncProbe().then(() => syncSoon(true), (e: unknown) => console.warn('[v2] status probe failed:', e))
      // Apart from the probe, so a tap on a push that started the app opens the profile also offline. A phone that
      // allowed pushes sends its token again: a new sign-in is a new row with no token (#1796).
      void startPush(false)
    },
    settled: () => {},
    // account.ts bumps its session epoch where the tokens change (`sessionEpoch`), before the UI knows.
    // The covers and the books held in memory are the previous account's.
    accountChanged: () => { clearImages(); syncStore.reset() },
    // account.ts already claimed the device library and adopted a guest's. The web stores in the WebView
    // (queued words, queued sessions) are re-keyed as on the web.
    signedIn: async (merge) => { if (merge) await applyMergeMap(merge) },
    restored: async () => syncSoon(true),
  },
  // A failed or slow move must not hold the app: the database waits for the move itself (`sqliteDb.ts`).
  // A link that started the app sets the first page, so it is read before the first render too.
  ready: () => Promise.all([
    withDeadline(installMove(), 5000).catch(() => {}),
    withDeadline(startAppLinks(), 2000).catch(() => {}),
  ]).then(() => {}),
  appStarted: () => void startLiveUpdate(),
  siteChrome: false,
  appShell: true,
  imageSrc,
  onBackButton,
  keepAwake,
  underBars,
  statusBarHidden,
  systemTextMenu,
  edgeHandle,
  onAppHidden: (h) => {
    onHidden.add(h)
    return () => { onHidden.delete(h) }
  },
  sync: { status: syncStatus, run: async () => { await syncNow(true) } },
  haptic,
  vocabReminder,
  push: { ask: () => void startPush(true) },
  appBuild,
  appUpdate,
  google,
  library,
  vocabulary,
  highlights,
}
