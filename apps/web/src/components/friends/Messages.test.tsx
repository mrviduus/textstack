import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getFriends: vi.fn(), markMessagesRead: vi.fn(), sendRequest: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), friendsApi: api }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'anya', isGuest: false }, isLoading: false }) }))

import { FriendsSection } from './FriendsSection'

const state = (readThrough: number, hasProfile = true) => ({
  discoverable: false, friends: [], incoming: [], outgoing: [],
  messages: { readThrough, founder: { userId: 'f', name: 'Vasyl Founder', avatarUrl: null, hasProfile } },
})
const show = () => render(<MemoryRouter><FriendsSection /></MemoryRouter>)

describe('the messages of TextStack on the profile', () => {
  beforeEach(() => {
    api.getFriends.mockReset()
    api.markMessagesRead.mockReset().mockResolvedValue(undefined)
    api.sendRequest.mockReset().mockResolvedValue('accepted')
  })

  it('opens the welcome by itself once, marks it read, and keeps it in the list', async () => {
    api.getFriends.mockResolvedValueOnce(state(0)).mockResolvedValue(state(1))
    show()
    const dialog = await screen.findByRole('dialog', { name: 'Welcome!' })
    await vi.waitFor(() => expect(api.markMessagesRead).toHaveBeenCalledExactlyOnceWith(1))
    expect(within(dialog).getByText(/my book collection/)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'See my books' })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await vi.waitFor(() => expect(screen.queryByText('New')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: /^Welcome!/ }))
    expect(screen.getByRole('dialog', { name: 'Welcome!' })).toBeInTheDocument()
    expect(api.markMessagesRead).toHaveBeenCalledOnce()
  })

  it('adds the founder as a friend only after a tap, with no book named', async () => {
    api.getFriends.mockResolvedValue(state(0))
    show()
    const add = await screen.findByRole('button', { name: 'Add Vasyl as a friend' })
    expect(api.sendRequest).not.toHaveBeenCalled()
    fireEvent.click(add)
    await vi.waitFor(() => expect(api.sendRequest).toHaveBeenCalledOnce())
    expect(api.sendRequest.mock.calls[0].slice(0, 3)).toEqual(['f', null, null])
  })

  it('stays new when the server did not get the read mark, and does not open by itself when it is read', async () => {
    api.markMessagesRead.mockRejectedValue(new TypeError('Failed to fetch'))
    api.getFriends.mockResolvedValue(state(0, false))
    const { unmount } = show()
    await screen.findByRole('dialog')
    expect(screen.getByText('New')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'See my books' })).toBeNull()
    expect(screen.queryByText(/my book collection/)).toBeNull()
    unmount()

    api.getFriends.mockResolvedValue(state(1))
    show()
    await screen.findByRole('heading', { name: 'Messages' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows no messages when the account has none', async () => {
    api.getFriends.mockResolvedValue({ ...state(0), messages: null })
    show()
    await screen.findByRole('heading', { name: 'Friends' })
    expect(screen.queryByRole('heading', { name: 'Messages' })).toBeNull()
  })
})
