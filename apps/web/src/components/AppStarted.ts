import { useEffect } from 'react'
import { platform } from '../platform'
import { appReady } from '../loading/scene'

/** The library ends the start scene when its books are there. A slow answer does not hold the scene longer than this. */
const LIBRARY_WAIT_MS = 1000

/**
 * `platform.appStarted` after the first real screen committed (#1762): then the Android app's live update bundle
 * does not roll back. Render `<AppStarted />` as a sibling of the route screen, inside the screen's Suspense
 * boundary (Layout, and the reader routes in App). While a lazy screen loads, the boundary shows its fallback and
 * this effect does not run. When the screen throws, the ErrorBoundary shows its fallback, and it never runs: the
 * bundle rolls back. `platform.appStarted` runs its work once per app start.
 */
export function AppStarted() {
  useEffect(() => {
    platform.appStarted?.()
    if (!/\/library\/?$/.test(location.pathname)) return appReady()
    const timer = setTimeout(appReady, LIBRARY_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  return null
}
