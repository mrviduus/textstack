import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getFriends: vi.fn(), setDiscoverable: vi.fn(), decide: vi.fn(), removeFriend: vi.fn(), unblockReader: vi.fn() }))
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
    expect(screen.getByRole('heading', { name: 'Friends' })).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Decline Anya' })).toHaveTextContent('Decline')
    expect(screen.getByRole('button', { name: 'Accept Anya' })).toHaveTextContent('Accept')
    // What an accept does, before the tap: it also shares the book of the request.
    expect(screen.getByRole('button', { name: 'Accept Anya' })).toHaveAccessibleDescription(/you are friends, and Anya can read your copy of E2E V2 sync/)
    // The badge of the Profile tab counts the requests again after a decision.
    const counted = vi.fn()
    window.addEventListener('textstack:data:friends', counted)
    fireEvent.click(screen.getByRole('button', { name: 'Accept Anya' }))
    expect(await screen.findByText('Anya', { exact: true })).toBeInTheDocument()
    expect(api.decide).toHaveBeenCalledWith('r1', 'friends')
    expect(counted).toHaveBeenCalledOnce()
    window.removeEventListener('textstack:data:friends', counted)
    expect(screen.queryByRole('button', { name: 'Accept Anya' })).toBeNull()
  })

  it('says that a request with no book shares no book', async () => {
    api.getFriends.mockResolvedValue({ ...empty, incoming: [{ ...request, bookTitle: null }] })
    render(<FriendsSection />)
    expect(await screen.findByRole('button', { name: 'Accept Anya' })).toHaveAccessibleDescription(/None of your books is shared/)
  })

  it('says that the friend can read the book now, when the accept shared it (#1798)', async () => {
    api.getFriends.mockResolvedValue({ ...empty, incoming: [request] })
    api.decide.mockResolvedValue('shared')
    render(<FriendsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Accept Anya' }))
    expect(await screen.findByText('Anya can read E2E V2 sync now')).toBeInTheDocument()
  })

  it('takes the decided request off the list at once, so nobody taps it twice', async () => {
    api.getFriends.mockResolvedValue({ ...empty, incoming: [request] })
    api.decide.mockReturnValue(new Promise(() => {}))
    render(<FriendsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Accept Anya' }))
    expect(screen.queryByRole('button', { name: 'Accept Anya' })).toBeNull()
    expect(api.decide).toHaveBeenCalledOnce()
  })

  it('removes a friend after one question, and says what goes', async () => {
    api.getFriends.mockResolvedValueOnce({ ...empty, friends: [{ userId: 'u2', name: 'Anya', avatarUrl: null }] }).mockResolvedValue(empty)
    api.removeFriend.mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    render(<FriendsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Anya' }))
    expect(api.removeFriend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Anya' }))
    const confirm = screen.getByRole('button', { name: 'Remove' })
    expect(confirm).toHaveAccessibleDescription(/Remove Anya from your friends\?.*go from both libraries/)
    // A failure keeps the friend and the question.
    fireEvent.click(confirm)
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not work')
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await vi.waitFor(() => expect(screen.queryByText(/Anya/)).toBeNull())
    expect(api.removeFriend).toHaveBeenLastCalledWith('u2')
  })

  it('lists a blocked reader, and Unblock takes the reader off the list', async () => {
    api.getFriends.mockResolvedValueOnce({ ...empty, blocked: [{ userId: 'u3', name: 'Boris', avatarUrl: null }] }).mockResolvedValue({ ...empty, blocked: [] })
    api.unblockReader.mockReset().mockResolvedValue(undefined)
    render(<FriendsSection />)
    expect(await screen.findByText('Blocked readers')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Unblock Boris' }))
    await vi.waitFor(() => expect(screen.queryByText('Boris')).toBeNull())
    expect(api.unblockReader).toHaveBeenCalledWith('u3')
  })

  it('says so when a decision fails, and keeps the request', async () => {
    api.getFriends.mockResolvedValue({ ...empty, incoming: [request] })
    api.decide.mockRejectedValue(new Error('500'))
    render(<FriendsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Decline Anya' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not work')
    expect(screen.getByRole('button', { name: 'Accept Anya' })).toBeInTheDocument()
  })

  it('the event goes out even when the reload after a decision fails', async () => {
    api.getFriends.mockResolvedValueOnce({ ...empty, incoming: [request] }).mockRejectedValue(new Error('offline'))
    const counted = vi.fn()
    window.addEventListener('textstack:data:friends', counted)
    render(<FriendsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Accept Anya' }))
    await vi.waitFor(() => expect(counted).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alert')).toBeNull()
    window.removeEventListener('textstack:data:friends', counted)
  })

  it('two sections on the screen stay in step after a decision in one of them', async () => {
    api.getFriends
      .mockResolvedValueOnce({ ...empty, incoming: [request] })
      .mockResolvedValueOnce({ ...empty, incoming: [request] })
      .mockResolvedValue({ ...empty, friends: [{ userId: 'u2', name: 'Anya', avatarUrl: null }] })
    render(<><FriendsSection /><FriendsSection /></>)
    const accepts = await screen.findAllByRole('button', { name: 'Accept Anya' })
    expect(accepts).toHaveLength(2)
    fireEvent.click(accepts[0])
    await vi.waitFor(() => expect(screen.queryAllByRole('button', { name: 'Accept Anya' })).toHaveLength(0))
    expect(screen.getAllByText('Anya', { exact: true })).toHaveLength(2)
  })
})
