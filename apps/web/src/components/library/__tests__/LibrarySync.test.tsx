import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'

const { sync, online } = vi.hoisted(() => ({
  sync: { status: vi.fn() },
  online: { value: true },
}))
vi.mock('../../../platform', () => ({ platform: { sync } }))
vi.mock('../../../hooks/useOnline', () => ({ useOnline: () => online.value }))

import { LibrarySync } from '../LibrarySync'
import { emitDataChange } from '../../../lib/dataEvents'

const status = (s: Partial<{ last: number | null; pending: number; refused: boolean }>) =>
  sync.status.mockResolvedValue({ last: null, pending: 0, refused: false, ...s })

describe('The sync status in the Library (#1861)', () => {
  afterEach(() => { cleanup(); vi.resetAllMocks(); online.value = true })

  it('all sent and pulled: says when', async () => {
    status({ last: Date.now() })
    render(<LibrarySync />)
    expect(await screen.findByText('Synced just now')).toBeTruthy()
  })

  it('changes wait on the device: says how many', async () => {
    status({ last: Date.now(), pending: 2 })
    render(<LibrarySync />)
    expect(await screen.findByText('Changes that wait to sync: 2')).toBeTruthy()
  })

  it('no network: says the changes are kept on the device', async () => {
    online.value = false
    status({ last: Date.now(), pending: 2 })
    render(<LibrarySync />)
    expect(await screen.findByText('No connection. Your changes are kept on this device.')).toBeTruthy()
  })

  it("another account's library: says so before anything else", async () => {
    online.value = false
    status({ refused: true, pending: 2 })
    render(<LibrarySync />)
    expect(await screen.findByText("This phone's library belongs to another account. Sign in with that account to sync it.")).toBeTruthy()
  })

  it('a pass that ends: the line is read again', async () => {
    status({ pending: 1 })
    render(<LibrarySync />)
    expect(await screen.findByText('Changes that wait to sync: 1')).toBeTruthy()
    status({ last: Date.now() })
    act(() => emitDataChange('sync'))
    expect(await screen.findByText('Synced just now')).toBeTruthy()
  })

  it('never synced and nothing waits: no text', async () => {
    status({})
    render(<LibrarySync />)
    expect((await screen.findByRole('status')).textContent).toBe('')
  })
})
