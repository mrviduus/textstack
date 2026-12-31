import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const profiles = vi.hoisted(() => ({ getProfile: vi.fn(), unpublish: vi.fn(), publishedCoverUrl: () => null }))
const friends = vi.hoisted(() => ({ getFriends: vi.fn(), sendRequest: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), profilesApi: profiles, friendsApi: friends }))
const auth = vi.hoisted(() => ({ user: null as { id: string; isGuest: boolean } | null, openAuthModal: vi.fn() }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: auth.user, isLoading: false, openAuthModal: auth.openAuthModal }) }))

import { ApiError } from '@textstack/shared'
import { PublicProfilePage } from './PublicProfilePage'

const book = (bookId: string, title: string) => ({ bookId, title, author: null, coverVersion: null })
const nobody = { discoverable: false, friends: [], incoming: [], outgoing: [] }
const open = () => render(
  <MemoryRouter initialEntries={['/en/profiles/vasyl']}>
    <Routes><Route path="/en/profiles/:userId" element={<PublicProfilePage />} /></Routes>
  </MemoryRouter>)

describe('The public profile of a reader', () => {
  beforeEach(() => {
    auth.user = null
    auth.openAuthModal.mockReset()
    profiles.getProfile.mockReset().mockResolvedValue({ userId: 'vasyl', name: 'Vasyl', avatarUrl: null, books: [book('b1', 'Dune'), book('b2', 'Emma')] })
    profiles.unpublish.mockReset().mockResolvedValue(undefined)
    friends.getFriends.mockReset().mockResolvedValue(nobody)
    friends.sendRequest.mockReset().mockResolvedValue('pending')
  })

  it('shows the books to a visitor, who needs an account to connect', async () => {
    open()
    expect(await screen.findByRole('heading', { name: 'Vasyl' })).toBeInTheDocument()
    expect(screen.getByText('Dune')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Take/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Create an account to connect' }))
    expect(auth.openAuthModal).toHaveBeenCalledWith('register')
    expect(friends.getFriends).not.toHaveBeenCalled()
  })

  it('Connect sends a friend request that names no book', async () => {
    auth.user = { id: 'anya', isGuest: false }
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Connect with Vasyl' }))
    expect(await screen.findByText('Request sent')).toBeInTheDocument()
    expect(friends.sendRequest).toHaveBeenCalledWith('vasyl', null, null, undefined, false, undefined)
  })

  it.each([
    ['a friend', { friends: [{ userId: 'vasyl' }] }, 'Friend'],
    ['a reader already asked', { outgoing: [{ id: 'r', toUserId: 'vasyl' }] }, 'Request sent'],
    ['a reader who asked first', { incoming: [{ id: 'r', fromUserId: 'vasyl' }] }, 'Vasyl asked you first. Answer in your profile'],
  ])('offers no Connect for %s', async (_, state, text) => {
    auth.user = { id: 'anya', isGuest: false }
    friends.getFriends.mockResolvedValue({ ...nobody, ...state })
    open()
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Connect/ })).toBeNull()
  })

  it('the reader takes books back on their own page, and the last one makes it not public', async () => {
    auth.user = { id: 'vasyl', isGuest: false }
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Take Dune back' }))
    await waitFor(() => expect(screen.queryByText('Dune')).toBeNull())
    expect(screen.queryByRole('button', { name: /^Connect/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Take Emma back' }))
    expect(await screen.findByText(/^Nothing is public yet/)).toBeInTheDocument()
  })

  it.each([[404, 'There is no public profile here.'], [500, 'That did not work. Try again.']])('answers %i with words', async (status, text) => {
    profiles.getProfile.mockRejectedValue(new ApiError(status, 'x'))
    open()
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})
