import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getFriends: vi.fn(), setDiscoverable: vi.fn(), decide: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), friendsApi: api }))

import { FriendsSection } from './FriendsSection'

const request = { id: 'r1', fromUserId: 'u2', fromName: 'Anya', fromAvatarUrl: null, bookTitle: 'E2E V2 sync', createdAt: '2026-12-03T00:00:00Z' }
const empty = { discoverable: false, friends: [], incoming: [], outgoing: [] }

describe('the friends part of the profile', () => {
  beforeEach(() => {
    api.getFriends.mockReset()
    api.setDiscoverable.mockReset().mockResolvedValue(undefined)
    api.decide.mockReset().mockResolvedValue(undefined)
  })

  it('is not shown when the API does not answer', async () => {
    api.getFriends.mockRejectedValue(new Error('403'))
    const { container } = render(<FriendsSection />)
    await Promise.resolve()
    expect(container).toBeEmptyDOMElement()
  })

  it('turns on "Show me on book cards" at once, with no Save', async () => {
    api.getFriends.mockResolvedValue(empty)
    render(<FriendsSection />)
    const showMe = await screen.findByRole('switch', { name: 'Show me on book cards' })
    expect(showMe).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByText('Friends', { exact: true })).toBeNull()
    fireEvent.click(showMe)
    await vi.waitFor(() => expect(showMe).toHaveAttribute('aria-checked', 'true'))
    expect(api.setDiscoverable).toHaveBeenCalledWith(true)
  })

  it('accepts a friend request, and then shows the friend in the list', async () => {
    api.getFriends
      .mockResolvedValueOnce({ ...empty, incoming: [request] })
      .mockResolvedValueOnce({ ...empty, friends: [{ userId: 'u2', name: 'Anya', avatarUrl: null }] })
    render(<FriendsSection />)
    expect(await screen.findByText('Anya wants to read E2E V2 sync together')).toBeInTheDocument()
    expect(screen.getByText('Friend requests')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decline Anya' })).toHaveTextContent('Cancel')
    fireEvent.click(screen.getByRole('button', { name: 'Accept Anya' }))
    expect(await screen.findByText('Anya', { exact: true })).toBeInTheDocument()
    expect(api.decide).toHaveBeenCalledWith('r1', 'friends')
    expect(screen.getByText('Friends', { exact: true })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept Anya' })).toBeNull()
  })

  it('says so when a decision fails, and keeps the request', async () => {
    api.getFriends.mockResolvedValue({ ...empty, incoming: [request] })
    api.decide.mockRejectedValue(new Error('500'))
    render(<FriendsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Decline Anya' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not work')
    expect(screen.getByRole('button', { name: 'Accept Anya' })).toBeInTheDocument()
  })
})
