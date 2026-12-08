import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

const { sync, emitDataChange } = vi.hoisted(() => ({
  sync: { now: vi.fn(), last: vi.fn((): number | null => null) },
  emitDataChange: vi.fn(),
}))
vi.mock('../../../platform', () => ({ platform: { sync } }))
vi.mock('../../../lib/dataEvents', () => ({ emitDataChange: (e: string) => emitDataChange(e) }))

import { LibrarySync } from '../LibrarySync'

describe('Sync now in the Library (#1861)', () => {
  afterEach(() => { cleanup(); vi.resetAllMocks(); sync.last.mockReturnValue(null) })

  it('a done sync says when, and the Library reads its list again', async () => {
    sync.now.mockResolvedValueOnce('done')
    render(<LibrarySync />)
    sync.last.mockReturnValue(Date.now())
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText('Synced just now')).toBeTruthy()
    expect(emitDataChange).toHaveBeenCalledWith('user-books')
  })

  it('with no network, it says the changes are kept on the device', async () => {
    sync.now.mockResolvedValueOnce('offline')
    render(<LibrarySync />)
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText('No connection. Your changes are kept on this device.')).toBeTruthy()
    expect(emitDataChange).not.toHaveBeenCalled()
  })

  it('a failed sync asks to try again, and the list is read again: the pulls may have landed', async () => {
    sync.now.mockResolvedValueOnce('failed')
    render(<LibrarySync />)
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText('Could not sync. Your changes are kept on this device: try again.')).toBeTruthy()
    expect(emitDataChange).toHaveBeenCalledWith('user-books')
  })

  it('a sync that throws counts as failed', async () => {
    sync.now.mockRejectedValueOnce(new Error('boom'))
    render(<LibrarySync />)
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText('Could not sync. Your changes are kept on this device: try again.')).toBeTruthy()
  })

  it("another account's library: says so, not try again", async () => {
    sync.now.mockResolvedValueOnce('refused')
    render(<LibrarySync />)
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(await screen.findByText("This phone's library belongs to another account. Sign in with that account to sync it.")).toBeTruthy()
  })

  it('never synced: no status text', () => {
    render(<LibrarySync />)
    expect(screen.getByRole('status').textContent).toBe('')
  })
})
