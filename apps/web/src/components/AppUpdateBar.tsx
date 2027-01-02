import { useEffect, useState } from 'react'
import { platform, type AppUpdate } from '../platform'
import { useTranslation } from '../hooks/useTranslation'
import { readItem, writeItem } from '../lib/safeLocalStorage'

/** The version code that the reader said "not now" to. The next version asks again. */
const LATER_KEY = 'app-update:later'

/**
 * A newer version of the Android app is in Play (`platform.appUpdate`), on the library only: never over a book. Play
 * asks the reader, downloads while the app stays open, and a restart installs it.
 */
export function AppUpdateBar() {
  const { t } = useTranslation()
  const [update, setUpdate] = useState<AppUpdate | null>(null)
  const [later, setLater] = useState(() => Number(readItem(LATER_KEY)) || null)
  // The state whose button waits for Play, and the one whose button failed: the next state starts clean.
  const [busy, setBusy] = useState<AppUpdate['state'] | null>(null)
  const [broke, setBroke] = useState<AppUpdate['state'] | null>(null)
  useEffect(() => platform.appUpdate?.watch(setUpdate), [])
  if (!update || update.state === 'none') return null

  const { state, version } = update
  const offer = state === 'available' || state === 'failed'
  if (offer && version === later) return null

  const text = {
    available: t('library.update.available'),
    downloading: t('library.update.downloading'),
    ready: t('library.update.ready'),
    failed: t('library.update.failed'),
  }[broke === state ? 'failed' : state]
  // After a failure the bar says so and keeps its button. One call at a time: a second tap would start a second update.
  const run = async (call: () => Promise<void> | undefined) => {
    setBusy(state)
    setBroke(null)
    try { await call() } catch { setBroke(state) } finally { setBusy(null) }
  }
  return (
    <div className="app-update">
      <span className="app-update__text" role="status">{text}</span>
      {offer && (
        <button type="button" className="app-update__action" disabled={busy === state} onClick={() => void run(() => platform.appUpdate?.start())}>
          {t('library.update.start')}
        </button>
      )}
      {state === 'ready' && (
        <button type="button" className="app-update__action" disabled={busy === state} onClick={() => void run(() => platform.appUpdate?.restart())}>
          {t('library.update.restart')}
        </button>
      )}
      {offer && (
        <button type="button" className="app-update__close" aria-label={t('library.update.later')} onClick={() => { writeItem(LATER_KEY, String(version)); setLater(version) }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      )}
    </div>
  )
}
