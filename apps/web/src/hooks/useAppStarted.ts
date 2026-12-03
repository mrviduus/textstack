import { useEffect } from 'react'
import { platform } from '../platform'

/**
 * `platform.appStarted` after the app's first real commit. App calls it, inside the ErrorBoundary: when the first
 * render throws, the boundary shows its fallback, this effect never runs, and the Android app's live update
 * bundle rolls back (#1762).
 */
export function useAppStarted() {
  useEffect(() => { platform.appStarted?.() }, [])
}
