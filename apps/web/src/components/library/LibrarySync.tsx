import { useEffect, useState } from 'react'
import { formatTimeAgo } from '@textstack/shared'
import { platform } from '../../platform'
import { emitDataChange } from '../../lib/dataEvents'
import { useTranslation } from '../../hooks/useTranslation'

type State = 'idle' | 'syncing' | 'offline' | 'failed' | 'refused'

/**
 * "Sync now" and when the last sync was (#1861), Android only (`platform.sync`). A tap runs a sync pass: this
 * device sends what it keeps and pulls what changed on the others; then the Library reads its list again.
 * A failed or offline tap loses nothing: the changes wait on the device for the next pass.
 */
export function LibrarySync() {
  const { t } = useTranslation()
  const [state, setState] = useState<State>('idle')
  const [last, setLast] = useState(() => platform.sync?.last() ?? null)
  // "just now" turns into "1m ago" while the screen is open.
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => { setLast(platform.sync?.last() ?? null); tick((n) => n + 1) }, 30_000)
    return () => clearInterval(id)
  }, [])
  if (!platform.sync) return null
  const { now, last: lastDone } = platform.sync

  const sync = async () => {
    setState('syncing')
    const result = await now().catch(() => 'failed' as const)
    setLast(lastDone())
    // A session that changed during the pass: nothing to say about this one.
    setState(result === 'done' || result === 'dropped' ? 'idle' : result)
    // A failed pass may still have pulled: the list is read again too.
    if (result === 'done' || result === 'failed') emitDataChange('user-books')
  }

  const status = state === 'syncing' ? t('library.sync.syncing')
    : state === 'offline' ? t('library.sync.offline')
      : state === 'failed' ? t('library.sync.failed')
        : state === 'refused' ? t('library.sync.refused')
          : last ? t('library.sync.synced', { ago: formatTimeAgo(new Date(last).toISOString()) }) : ''
  return (
    <div className="library-sync">
      <button type="button" className="library-sync__btn" onClick={() => void sync()} disabled={state === 'syncing'} aria-label={t('library.sync.now')} title={t('library.sync.now')}>
        {/* An inline drawing: the icon font does not load offline. */}
        <svg className={state === 'syncing' ? 'library-sync__spin' : undefined} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 12a9 9 0 01-15.5 6.2M3 12a9 9 0 0115.5-6.2" />
          <path d="M21 4v5h-5M3 20v-5h5" />
        </svg>
        <span>{t('library.sync.now')}</span>
      </button>
      <span className="library-sync__status" role="status">{status}</span>
    </div>
  )
}
