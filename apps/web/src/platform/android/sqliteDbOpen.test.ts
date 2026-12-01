// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// #1724: a page reload inside a transaction left the native transaction open, so every next open was "locked".
const calls: string[] = []
let active: boolean | 'no connection' = false
const plugin = {
  isTransactionActive: vi.fn(async () => {
    if (active === 'no connection') throw new Error('No available connection for database textstack-v2')
    return { result: active }
  }),
  rollbackTransaction: vi.fn(async () => { calls.push('rollback') }),
}
const connection = { isDBOpen: async () => ({ result: false }), open: async () => { calls.push('open') } }

vi.mock('./installMove', () => ({ installMove: async () => {} }))
vi.mock('@capacitor-community/sqlite', () => ({
  CapacitorSQLite: plugin,
  SQLiteConnection: class {
    checkConnectionsConsistency = async () => { calls.push('consistency'); return { result: false } }
    isConnection = async () => ({ result: false })
    createConnection = async () => connection
  },
}))

const openDeviceDb = async () => (await import('./sqliteDb')).deviceDb()

describe('the device database open', () => {
  beforeEach(() => {
    vi.resetModules()
    calls.length = 0
  })

  it('deviceDb_AReloadLeftATransactionOpen_RolledBackBeforeTheOpen', async () => {
    active = true
    await openDeviceDb()
    expect(calls).toEqual(['rollback', 'consistency', 'open'])
    expect(plugin.rollbackTransaction).toHaveBeenCalledWith({ database: 'textstack-v2' })
  })

  it('deviceDb_TheRollbackFails_TheOpenGoesOn', async () => {
    active = true
    plugin.rollbackTransaction.mockRejectedValueOnce(new Error('Failed in rollbackTransaction'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await openDeviceDb()
    expect(calls).toEqual(['consistency', 'open'])
  })

  it.each([false, 'no connection' as const])('deviceDb_NoTransactionOpen_%s_OpensWithNoRollback', async (state) => {
    active = state
    await openDeviceDb()
    expect(calls).toEqual(['consistency', 'open'])
  })
})
