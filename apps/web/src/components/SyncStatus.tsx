import { useCallback, useEffect, useState } from 'react'
import { formatTimeAgo } from '@textstack/shared'
import { platform, type SyncStatus as Status } from '../platform'
import { useDataChange } from '../lib/dataEvents'
import { useOnline } from '../hooks/useOnline'
import { useTranslation } from '../hooks/useTranslation'

type State = 'off' | 'refused' | 'offline' | 'running' | 'failed' | 'pending' | 'synced' | 'never'

/** The mark in the cloud for each state. An inline drawing, as the other bar buttons: the icon font does not load offline. */
const MARK: Record<State, string | null> = {
  synced: 'M9.5 14l2 2 3.5-3.5',
  pending: 'M12 17v-5M9.5 14.5L12 12l2.5 2.5',
  running: null,
  never: null,
  failed: 'M12 11v3M12 17h.01',
  refused: 'M12 11v3M12 17h.01',
  offline: 'M3 3l18 18',
  off: 'M3 3l18 18',
}

function stateOf(s: Status, online: boolean): State {
  if (s.off) return 'off'
  if (s.refused) return 'refused'
  if (!online) return 'offline'
  if (s.running) return 'running'
  if (s.failed) return 'failed'
  if (s.pending) return 'pending'
  return s.last ? 'synced' : 'never'
}

/**
 * What is synced and what is not (#1861, #1872), Android only (`platform.sync`). The app syncs by itself: when it
 * shows again, when it goes to the background, when the network comes back, and now and then while it is open. A tap
 * starts a pass at once. `line`: a cloud and the text (the Library). `icon`: the cloud only, the text is its name
 * (the top bar of the reading screen).
 */
export function SyncStatus({ variant }: { variant: 'line' | 'icon' }) {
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
  useDataChange(['sync', 'sync-status'], read)
  if (!platform.sync || !status) return null

  const state = stateOf(status, online)
  const text = {
    off: t('library.sync.off'),
    refused: t('library.sync.refused'),
    offline: t('library.sync.offline'),
    running: t('library.sync.running'),
    failed: t('library.sync.failed'),
    pending: t('library.sync.pending', { count: status.pending }),
    synced: t('library.sync.synced', { ago: status.last ? formatTimeAgo(new Date(status.last).toISOString()) : '' }),
    never: t('library.sync.never'),
  }[state]
  // A pass can do nothing with the sync off, for another account's library or with no network; one that runs takes
  // no second tap.
  const idle = state !== 'off' && state !== 'refused' && state !== 'offline' && state !== 'running'
  const mark = MARK[state]
  const icon = (
    <svg className={`sync-status__icon sync-status__icon--${state}`} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.5 19H9a7 7 0 116.71-9h1.79a4.5 4.5 0 110 9z" />
      {mark && <path d={mark} />}
    </svg>
  )
  const run = () => { void platform.sync?.run().catch(() => {}) }

  if (variant === 'icon') {
    return (
      <button className={`reader-top-bar__btn sync-status sync-status--${state}`} data-state={state} aria-label={text} title={text} aria-disabled={!idle} onClick={idle ? run : undefined}>
        {icon}
      </button>
    )
  }
  return (
    <button className={`library-sync sync-status sync-status--${state}`} data-state={state} aria-disabled={!idle} onClick={idle ? run : undefined}>
      {icon}
      <span role="status">{text}</span>
    </button>
  )
}
