import { useCallback, useEffect, useState } from 'react'
import { formatTimeAgo } from '@textstack/shared'
import { platform } from '../../platform'
import { useDataChange } from '../../lib/dataEvents'
import { useOnline } from '../../hooks/useOnline'
import { useTranslation } from '../../hooks/useTranslation'

type Status = Awaited<ReturnType<NonNullable<typeof platform.sync>['status']>>

/**
 * What is synced and what is not (#1861), Android only (`platform.sync`). The app syncs by itself: when it shows
 * again, when it goes to the background, when the network comes back, and now and then while it is open. This line
 * only says where it is: another account's library, no connection, the changes that wait, or when it last synced.
 */
export function LibrarySync() {
  const { t } = useTranslation()
  const online = useOnline()
  const [status, setStatus] = useState<Status | null>(null)
  const read = useCallback(() => { void platform.sync?.status().then(setStatus, () => {}) }, [])
  // Again every 30 s too: "just now" turns into "1m ago", and a change made here waits in the outbox.
  useEffect(() => {
    read()
    const id = setInterval(read, 30_000)
    return () => clearInterval(id)
  }, [read])
  useDataChange('sync', read)
  if (!platform.sync || !status) return null

  const text = status.refused ? t('library.sync.refused')
    : !online ? t('library.sync.offline')
      : status.pending ? t('library.sync.pending', { count: status.pending })
        : status.last ? t('library.sync.synced', { ago: formatTimeAgo(new Date(status.last).toISOString()) }) : ''
  return <p className="library-sync" role="status">{text}</p>
}
