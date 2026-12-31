import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const shell = vi.hoisted(() => ({ appShell: false }))
vi.mock('../platform', () => ({ platform: { get appShell() { return shell.appShell } } }))
const auth = vi.hoisted(() => ({ user: null as { id: string; isGuest: boolean } | null }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: auth.user }) }))
const friends = vi.hoisted(() => ({ getFriends: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), friendsApi: friends }))

import { FRIEND_REQUESTS_POLL_MS, TabBar, useWaiting } from './TabBar'
import { emitDataChange } from '../lib/dataEvents'

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const at = (path: string) => render(<MemoryRouter initialEntries={[path]}><TabBar /></MemoryRouter>)

describe('the phone tab bar', () => {
  beforeEach(() => {
    shell.appShell = false
    auth.user = null
    friends.getFriends.mockReset()
  })

  it('shows at every width in the Android app, and leaves with the page', () => {
    shell.appShell = true
    const { unmount } = at('/en/library')
    expect(document.documentElement).toHaveClass('has-tab-bar')
    unmount()
    expect(document.documentElement).not.toHaveClass('has-tab-bar')
  })

  it('stays hidden on a wide website', () => {
    at('/en/library')
    expect(document.documentElement).not.toHaveClass('has-tab-bar')
  })

  it('marks the tab of the page the reader is on', () => {
    at('/en/library')
    expect(screen.getByRole('link', { name: /library/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /profile/i })).not.toHaveAttribute('aria-current')
    // #1962: Vocabulary is in Profile, not in the bar.
    expect(screen.queryByRole('link', { name: /vocabulary/i })).toBeNull()
  })

  it('keeps the Library tab marked on a book page', () => {
    at('/en/library/my/42')
    expect(screen.getByRole('link', { name: /library/i })).toHaveAttribute('aria-current', 'page')
  })

  it('opens the upload dialog for "+", and Profile is a tab like the others', () => {
    const opened = vi.fn()
    window.addEventListener('textstack:open-upload', opened)
    at('/en/profile')
    fireEvent.click(screen.getByRole('button', { name: /upload/i }))
    window.removeEventListener('textstack:open-upload', opened)
    expect(opened).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('link', { name: /profile/i })).toHaveAttribute('aria-current', 'page')
  })

  // The count lives in the module: each test uses its own account, so no test sees the count of another.
  const request = { id: 'r1', fromUserId: 'anya', fromName: 'Anya', fromAvatarUrl: null, bookTitle: null, createdAt: '' }
  const waiting = (n: number) => ({ discoverable: false, friends: [], outgoing: [], incoming: Array.from({ length: n }, (_, i) => ({ ...request, id: `r${i}` })) })

  it('counts the friend requests that wait on the Profile tab, and counts again after a decision', async () => {
    auth.user = { id: 'vasyl-1', isGuest: false }
    friends.getFriends.mockResolvedValueOnce(waiting(2)).mockResolvedValueOnce(waiting(0))
    at('/en/library')
    const profile = screen.getByRole('link', { name: 'Profile' })
    expect(await screen.findByText('2')).toBeInTheDocument()
    expect(profile).toHaveAccessibleDescription('Friend requests: 2')
    emitDataChange('friends')
    await vi.waitFor(() => expect(screen.queryByText('2')).toBeNull())
    expect(friends.getFriends).toHaveBeenCalledTimes(2)
  })

  it('adds the messages not opened to the badge, and gives the same count to the menu of the web header', async () => {
    auth.user = { id: 'vasyl-10', isGuest: false }
    const founder = { userId: 'f', name: 'Vasyl', avatarUrl: null, hasProfile: false }
    friends.getFriends.mockResolvedValueOnce({ ...waiting(1), messages: { readThrough: 0, founder } }).mockResolvedValue({ ...waiting(1), messages: { readThrough: 1, founder } })
    const Menu = () => <p>menu {useWaiting('vasyl-10').count}</p>
    render(<Menu />)
    at('/en/library')
    expect(await screen.findByText('menu 2')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAccessibleDescription('Friend requests: 1. New messages: 1')
    emitDataChange('friends')
    expect(await screen.findByText('menu 1')).toBeInTheDocument()
  })

  it('keeps the count when the tab bar comes back after the reading screen, with no new call', async () => {
    auth.user = { id: 'vasyl-2', isGuest: false }
    friends.getFriends.mockResolvedValue(waiting(1))
    const { unmount } = at('/en/library')
    expect(await screen.findByText('1')).toBeInTheDocument()
    unmount()
    at('/en/vocabulary')
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(friends.getFriends).toHaveBeenCalledOnce()
  })

  it('counts again when the Profile tab opens, so the badge follows the profile', async () => {
    auth.user = { id: 'vasyl-3', isGuest: false }
    friends.getFriends.mockResolvedValueOnce(waiting(1)).mockResolvedValueOnce(waiting(3))
    const { unmount } = at('/en/library')
    expect(await screen.findByText('1')).toBeInTheDocument()
    unmount()
    at('/en/profile')
    expect(await screen.findByText('3')).toBeInTheDocument()
    expect(friends.getFriends).toHaveBeenCalledTimes(2)
  })

  it('never shows the count of the account before, also when the call for the new account fails', async () => {
    auth.user = { id: 'vasyl-5', isGuest: false }
    friends.getFriends.mockResolvedValueOnce(waiting(2)).mockRejectedValue(new TypeError('Failed to fetch'))
    const { rerender } = at('/en/library')
    expect(await screen.findByText('2')).toBeInTheDocument()
    auth.user = { id: 'anya-5', isGuest: false }
    rerender(<MemoryRouter initialEntries={['/en/library']}><TabBar /></MemoryRouter>)
    await vi.waitFor(() => expect(friends.getFriends).toHaveBeenCalledTimes(2))
    expect(document.querySelector('.tab-bar__badge')).toBeNull()
  })

  it('asks for no friends with no account, and shows no count offline', async () => {
    at('/en/library')
    expect(friends.getFriends).not.toHaveBeenCalled()

    auth.user = { id: 'vasyl-4', isGuest: false }
    friends.getFriends.mockRejectedValue(new TypeError('Failed to fetch'))
    at('/en/vocabulary')
    await vi.waitFor(() => expect(friends.getFriends).toHaveBeenCalledOnce())
    expect(document.querySelector('.tab-bar__badge')).toBeNull()
  })

  // #1796: a request that comes while the app is open shows with no tap.
  it('counts again every half minute while the tab bar is on the screen, and when it comes back, and tells the friends list', async () => {
    vi.useFakeTimers()
    shell.appShell = true
    const events = vi.fn()
    window.addEventListener('textstack:data:friends', events)
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    try {
      auth.user = { id: 'vasyl-6', isGuest: false }
      friends.getFriends.mockResolvedValueOnce(waiting(0)).mockResolvedValueOnce(waiting(1)).mockResolvedValueOnce(waiting(1)).mockResolvedValue(waiting(2))
      at('/en/library')
      await tick(0)
      expect(friends.getFriends).toHaveBeenCalledOnce()

      await tick(FRIEND_REQUESTS_POLL_MS)
      expect(screen.getByText('1')).toBeInTheDocument()
      // A new count is news for an open friends list. Its own reload (the event) asks once more: the same count, no event.
      expect(events).toHaveBeenCalledOnce()

      // Hidden: no call. Back on the screen: a call at once.
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      await tick(FRIEND_REQUESTS_POLL_MS)
      expect(friends.getFriends).toHaveBeenCalledTimes(3)
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      await tick(0)
      expect(screen.getByText('2')).toBeInTheDocument()
    } finally {
      window.removeEventListener('textstack:data:friends', events)
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      vi.useRealTimers()
    }
  })

  it('keeps the newest answer when an older call answers last', async () => {
    auth.user = { id: 'vasyl-7', isGuest: false }
    let slow: (v: unknown) => void = () => {}
    friends.getFriends.mockReturnValueOnce(new Promise((r) => { slow = r })).mockResolvedValueOnce(waiting(0))
    at('/en/library')
    await act(async () => { emitDataChange('friends') })
    await act(async () => { slow(waiting(1)) })
    expect(document.querySelector('.tab-bar__badge')).toBeNull()
  })

  // #1796, slice 2: a request that comes while the app is open is a notice; one that waited before is only the badge.
  it('shows a notice for a request that comes while the app is open, and none for one that waited before', async () => {
    vi.useFakeTimers()
    shell.appShell = true
    try {
      auth.user = { id: 'vasyl-8', isGuest: false }
      const old = { ...request, id: 'old', fromName: 'Anya' }
      const alice = { ...request, id: 'new', fromName: 'Alice', bookTitle: 'Dune' }
      const state = (incoming: object[]) => ({ discoverable: false, friends: [], outgoing: [], incoming })
      friends.getFriends.mockResolvedValueOnce(state([old])).mockResolvedValue(state([old, alice]))
      at('/en/library')
      await tick(0)
      expect(screen.queryByRole('status')).toBeNull()

      await tick(FRIEND_REQUESTS_POLL_MS)
      expect(screen.getByRole('status')).toHaveTextContent('Alice wants to read Dune together')
      expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows no notice on the profile, which lists the requests itself', async () => {
    vi.useFakeTimers()
    shell.appShell = true
    try {
      auth.user = { id: 'vasyl-9', isGuest: false }
      friends.getFriends.mockResolvedValueOnce(waiting(0)).mockResolvedValue(waiting(1))
      at('/en/profile')
      await tick(0)
      await tick(FRIEND_REQUESTS_POLL_MS)
      expect(screen.getByText('1')).toBeInTheDocument()
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
