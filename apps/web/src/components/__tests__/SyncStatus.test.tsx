import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react'
import type { SyncStatus as Status } from '../../platform'

const { sync, online } = vi.hoisted(() => ({
  sync: { status: vi.fn(), run: vi.fn() },
  online: { value: true },
}))
vi.mock('../../platform', () => ({ platform: { sync } }))
vi.mock('../../hooks/useOnline', () => ({ useOnline: () => online.value }))

import { SyncStatus } from '../SyncStatus'
import { emitDataChange } from '../../lib/dataEvents'

const status = (s: Partial<Status>) =>
  sync.status.mockResolvedValue({ last: null, pending: 0, refused: false, running: false, failed: false, off: false, ...s })

describe('The sync status (#1861, #1872)', () => {
  afterEach(() => { cleanup(); vi.resetAllMocks(); online.value = true })

  it('all sent and pulled: says when', async () => {
    status({ last: Date.now() })
    render(<SyncStatus variant="line" />)
    expect(await screen.findByText('Synced just now')).toBeTruthy()
  })

  it('changes wait on the device: says how many', async () => {
    status({ last: Date.now(), pending: 2 })
    render(<SyncStatus variant="line" />)
    expect(await screen.findByText('Changes that wait to sync: 2')).toBeTruthy()
  })

  it('a pass runs: says so, and a tap starts no second one', async () => {
    status({ last: Date.now(), pending: 2, running: true })
    render(<SyncStatus variant="line" />)
    fireEvent.click(await screen.findByText('Syncing…'))
    expect(sync.run).not.toHaveBeenCalled()
  })

  it('the last pass failed: says so, and a tap tries again', async () => {
    status({ last: Date.now(), pending: 1, failed: true })
    sync.run.mockResolvedValue(undefined)
    render(<SyncStatus variant="line" />)
    fireEvent.click(await screen.findByText('Could not sync. Tap to try again.'))
    expect(sync.run).toHaveBeenCalledOnce()
  })

  it('no network: says the changes are kept on the device, and a tap does nothing', async () => {
    online.value = false
    status({ last: Date.now(), pending: 2 })
    render(<SyncStatus variant="line" />)
    fireEvent.click(await screen.findByText('No connection. Your changes are kept on this device.'))
    expect(sync.run).not.toHaveBeenCalled()
  })

  it("another account's library: says so before anything else", async () => {
    online.value = false
    status({ refused: true, pending: 2, failed: true })
    render(<SyncStatus variant="line" />)
    expect(await screen.findByText("This phone's library belongs to another account. Sign in with that account to sync it.")).toBeTruthy()
  })

  it('the server has the sync off: says so, and a tap does nothing', async () => {
    status({ off: true })
    render(<SyncStatus variant="line" />)
    fireEvent.click(await screen.findByText('Sync is off on the server for now.'))
    expect(sync.run).not.toHaveBeenCalled()
  })

  it('a pass that starts: the status is read again', async () => {
    status({ pending: 1 })
    render(<SyncStatus variant="line" />)
    expect(await screen.findByText('Changes that wait to sync: 1')).toBeTruthy()
    status({ pending: 1, running: true })
    act(() => emitDataChange('sync-status'))
    expect(await screen.findByText('Syncing…')).toBeTruthy()
  })

  it('a pass that ends: the status is read again', async () => {
    status({ pending: 1 })
    render(<SyncStatus variant="line" />)
    expect(await screen.findByText('Changes that wait to sync: 1')).toBeTruthy()
    status({ last: Date.now() })
    act(() => emitDataChange('sync'))
    expect(await screen.findByText('Synced just now')).toBeTruthy()
  })

  it('never synced and nothing waits: says so, and a tap syncs', async () => {
    status({})
    sync.run.mockResolvedValue(undefined)
    render(<SyncStatus variant="line" />)
    fireEvent.click(await screen.findByText('Not synced yet. Tap to sync.'))
    expect(sync.run).toHaveBeenCalledOnce()
  })

  it('the reading screen: a cloud named by its status, a tap syncs', async () => {
    status({ last: Date.now(), pending: 3 })
    sync.run.mockResolvedValue(undefined)
    render(<SyncStatus variant="icon" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Changes that wait to sync: 3' }))
    expect(sync.run).toHaveBeenCalledOnce()
  })
})
