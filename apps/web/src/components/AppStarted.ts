import { useEffect } from 'react'
import { platform } from '../platform'

/**
 * `platform.appStarted` after the first real screen committed (#1762): then the Android app's live update bundle
 * does not roll back. Render `<AppStarted />` as a sibling of the route screen, inside the screen's Suspense
 * boundary (Layout, and the reader routes in App). While a lazy screen loads, the boundary shows its fallback and
 * this effect does not run. When the screen throws, the ErrorBoundary shows its fallback, and it never runs: the
 * bundle rolls back. `platform.appStarted` runs its work once per app start.
 */
export function AppStarted() {
  useEffect(() => { platform.appStarted?.() }, [])
  return null
}
