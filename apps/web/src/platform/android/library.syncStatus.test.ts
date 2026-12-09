// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { SyncResult } from './librarySync'

// The pass itself is faked: this checks only what the status says while it runs and after it ends (#1872).
let finish: (r: SyncResult) => void = () => {}
vi.mock('./librarySync', () => ({
  syncLibrary: (_lib: unknown, host: { ended(r: SyncResult, pushOnly: boolean): void }) =>
    new Promise<SyncResult>((resolve) => { finish = (r) => { host.ended(r, false); resolve(r) } }),
}))
vi.mock('./account', () => ({ storedUser: async () => ({ id: 'u1', isGuest: false }) }))
vi.mock('./api', () => ({ APP_HEADERS: {}, getAccessToken: async () => null, freshAccessToken: async () => null, onUnauthorized: async () => null }))
vi.mock('./syncClient', () => ({ startSyncProbe: async () => ({}) }))
vi.mock('./native', () => ({ uuid: { v4: () => 'id' } }))
vi.mock('./imageSrc', () => ({ keptCoverUrl: () => null }))
vi.mock('./deviceDownload', () => ({ deleteBook: async () => {}, retainBook: async () => true }))
vi.mock('./deviceLibrary', () => ({ deviceLocalLibrary: () => ({ outbox: async () => [] }), deviceRemovals: async () => new Set(), signedOutMayList: async () => true, LAST_SYNC: 'lastSync' }))

const { syncNow, syncStatus } = await import('./library')

describe('the sync status of a pass (#1872)', () => {
  it('says "running" while a pass runs, then "failed" after a failed pass, and a good pass clears it', async () => {
    const events: string[] = []
    window.addEventListener('textstack:data:sync-status', () => events.push('sync-status'))

    const first = syncNow(true)
    await vi.waitFor(() => expect(events.length).toBe(1))
    expect(await syncStatus()).toMatchObject({ running: true, failed: false })
    finish('failed')
    await first
    expect(await syncStatus()).toMatchObject({ running: false, failed: true, last: null })

    const second = syncNow(true)
    await vi.waitFor(() => expect(events.length).toBe(3))
    finish('done')
    await second
    expect(await syncStatus()).toMatchObject({ running: false, failed: false })
    expect((await syncStatus()).last).toBeGreaterThan(0)
  })

  it('the server has the sync off: says so', async () => {
    const pass = syncNow()
    await new Promise((r) => setTimeout(r))
    finish('off')
    await pass
    expect(await syncStatus()).toMatchObject({ off: true, failed: false })
  })
})
