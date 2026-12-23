// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SyncResult } from './librarySync'

// The pass itself is faked: this checks only what the status says while it runs and after it ends (#1872).
let finish: (r: SyncResult, pushOnly?: boolean) => void = () => {}
let passes = 0
vi.mock('./librarySync', () => ({
  syncLibrary: (_lib: unknown, host: { ended(r: SyncResult, pushOnly: boolean): void }) =>
    new Promise<SyncResult>((resolve) => { passes++; finish = (r, pushOnly = false) => { host.ended(r, pushOnly); resolve(r) } }),
}))
vi.mock('./account', () => ({ storedUser: async () => ({ id: 'u1', isGuest: false }) }))
vi.mock('./api', () => ({ APP_HEADERS: {}, getAccessToken: async () => null, freshAccessToken: async () => null, onUnauthorized: async () => null }))
vi.mock('./syncClient', () => ({ startSyncProbe: async () => ({}) }))
vi.mock('./native', () => ({ uuid: { v4: () => 'id' } }))
vi.mock('./imageSrc', () => ({ keptCoverUrl: () => null }))
vi.mock('./deviceDownload', () => ({ deleteBook: async () => {}, retainBook: async () => true }))
vi.mock('./deviceLibrary', () => ({ deviceLocalLibrary: () => ({ outbox: async () => [] }), deviceRemovals: async () => new Set(), signedOutMayList: async () => true, LAST_SYNC: 'lastSync' }))

const { resetRetry, syncNow, syncStatus } = await import('./library')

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

  // #2077: the network came a moment after the app opened, and "Could not sync" stayed until a tap.
  describe('the server is out of reach', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { resetRetry(); vi.useRealTimers() })
    const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
    const end = async (r: SyncResult, pushOnly = false) => { finish(r, pushOnly); await wait(0) }
    /** A pass that starts now, and how many have started since. */
    const start = async (retryFailed = true, pushOnly = false) => {
      void syncNow(retryFailed, pushOnly)
      await wait(0)
      const first = passes
      return () => passes - first
    }

    it('tries again by itself, and the pass that reaches the server ends it', async () => {
      const more = await start()
      await end('stopped')
      expect(await syncStatus()).toMatchObject({ running: false, retrying: true })
      await wait(2_000)
      expect(more()).toBe(1)
      await end('done')
      expect(await syncStatus()).toMatchObject({ retrying: false, failed: false })
      await wait(60_000)
      expect(more()).toBe(1)
    })

    it('says "failed" after the last try, and a later pass of the timer starts no new series', async () => {
      const more = await start()
      for (const ms of [2_000, 5_000, 15_000]) { await end('stopped'); await wait(ms) }
      await end('stopped')
      expect(more()).toBe(3)
      expect(await syncStatus()).toMatchObject({ retrying: false, failed: true })
      const later = await start(false)
      await end('stopped')
      await wait(60_000)
      expect(later()).toBe(0)
    })

    it('two passes that fail together at the start use one try', async () => {
      await start()
      await end('stopped')
      const more = await start(false)
      await end('stopped')
      await wait(2_000)
      expect(more()).toBe(1)
      await end('stopped')
      await wait(5_000)
      expect(more()).toBe(2)
    })

    it('a pass that only sends changes leaves the try that waits', async () => {
      await start()
      await end('stopped')
      const more = await start(false, true)
      await end('done', true)
      await wait(2_000)
      expect(more()).toBe(1)
    })

    it('the app hidden: no more tries, also after a pass that stops later; its return gives them back', async () => {
      const more = await start()
      resetRetry(true)
      await end('stopped')
      await wait(60_000)
      expect(more()).toBe(0)
      const back = await start()
      await end('stopped')
      await wait(2_000)
      expect(back()).toBe(1)
    })
  })
})
