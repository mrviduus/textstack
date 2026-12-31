import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const friends = vi.hoisted(() => ({ getInviter: vi.fn(), getFriends: vi.fn(), sendRequest: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), friendsApi: friends }))
const auth = vi.hoisted(() => ({ user: null as { id: string; isGuest: boolean } | null, openAuthModal: vi.fn() }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: auth.user, isLoading: false, openAuthModal: auth.openAuthModal }) }))

import { ApiError } from '@textstack/shared'
import { InvitePage } from './InvitePage'

const page = (hash = '#c0de') => (
  <MemoryRouter initialEntries={[`/en/invite/${hash}`]}>
    <Routes><Route path="/en/invite" element={<InvitePage />} /></Routes>
  </MemoryRouter>)

describe('The page behind an invite link', () => {
  beforeEach(() => {
    auth.user = null
    auth.openAuthModal.mockReset()
    friends.getInviter.mockReset().mockResolvedValue({ userId: 'vasyl', name: 'Vasyl', avatarUrl: null })
    friends.getFriends.mockReset().mockResolvedValue({ discoverable: false, friends: [], incoming: [], outgoing: [] })
    friends.sendRequest.mockReset().mockResolvedValue('pending')
  })

  it('a visitor taps Connect, makes an account, and the request goes by itself, once', async () => {
    const { rerender } = render(page())
    expect(await screen.findByRole('heading', { name: 'Vasyl invites you to TextStack' })).toBeInTheDocument()
    expect(friends.getInviter).toHaveBeenCalledWith('c0de')
    fireEvent.click(screen.getByRole('button', { name: 'Create an account to connect' }))
    expect(auth.openAuthModal).toHaveBeenCalledWith('register')
    auth.user = { id: 'anya', isGuest: false }
    rerender(page())
    expect(await screen.findByText('Vasyl needs to accept it.')).toBeInTheDocument()
    expect(friends.sendRequest).toHaveBeenCalledExactlyOnceWith('vasyl', null, null, undefined, false, 'c0de')
    expect(screen.getByRole('link', { name: 'Go to your library' })).toBeInTheDocument()
  })

  it('sends nothing for a reader who has not tapped Connect', async () => {
    auth.user = { id: 'anya', isGuest: false }
    render(page())
    expect(await screen.findByRole('button', { name: 'Connect with Vasyl' })).toBeInTheDocument()
    expect(friends.sendRequest).not.toHaveBeenCalled()
  })

  it('tells the owner that it is their own link', async () => {
    auth.user = { id: 'vasyl', isGuest: false }
    render(page())
    expect(await screen.findByText('This is your own link. Send it to a friend.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull()
  })

  it.each([[404, /does not work any more/], [400, /does not work any more/], [500, /That did not work/]])('answers %i with words', async (status, text) => {
    friends.getInviter.mockRejectedValue(new ApiError(status, 'x'))
    render(page())
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  it('a link with no code asks the API nothing', async () => {
    render(page(''))
    expect(await screen.findByText(/does not work any more/)).toBeInTheDocument()
    expect(friends.getInviter).not.toHaveBeenCalled()
  })
})
