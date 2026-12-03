import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: { id: 'u1', isGuest: false } as { id: string; isGuest: boolean } | null }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: auth.user !== null, isLoading: false, user: auth.user }) }))
const api = vi.hoisted(() => ({
  catalog: { getWork: vi.fn(), listWishlist: vi.fn() },
  friends: { listReaders: vi.fn(), sendRequest: vi.fn() },
}))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), catalogApi: api.catalog, friendsApi: api.friends }))

import { ApiError } from '@textstack/shared'
import { CatalogWorkPage } from './CatalogPage'

const work = { workKey: 'OL1W', title: 'E2E V2 sync', author: 'E2E Author', coverId: null, firstPublishYear: null, description: null }
const vasyl = { userId: 'u2', name: 'Vasyl', avatarUrl: null, isFriend: false, requested: false }

const renderCard = () => render(
  <MemoryRouter initialEntries={['/catalog/works/OL1W']}>
    <Routes><Route path="/catalog/works/:workKey" element={<CatalogWorkPage />} /></Routes>
  </MemoryRouter>,
)

describe('Readers on the book card', () => {
  beforeEach(() => {
    auth.user = { id: 'u1', isGuest: false }
    api.catalog.getWork.mockResolvedValue(work)
    api.catalog.listWishlist.mockResolvedValue([])
    api.friends.listReaders.mockReset().mockResolvedValue([vasyl])
    api.friends.sendRequest.mockReset().mockResolvedValue('pending')
  })

  it('shows the readers of the book, and "Read together" sends a friend request', async () => {
    renderCard()
    expect(await screen.findByRole('heading', { name: 'Readers' })).toBeInTheDocument()
    expect(api.friends.listReaders).toHaveBeenCalledWith('OL1W', 'E2E V2 sync', 'E2E Author')
    fireEvent.click(screen.getByRole('button', { name: 'Read together with Vasyl' }))
    expect(await screen.findByText('Request sent')).toBeInTheDocument()
    expect(api.friends.sendRequest).toHaveBeenCalledWith('u2', 'OL1W', 'E2E V2 sync')
  })

  it('shows a friend as "Friend", with no button', async () => {
    api.friends.listReaders.mockResolvedValue([{ ...vasyl, isFriend: true }])
    renderCard()
    expect(await screen.findByText('Friend', { exact: true })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Read together/ })).toBeNull()
  })

  it('shows "Friend" when the other reader had asked first (the request is accepted)', async () => {
    api.friends.sendRequest.mockResolvedValue('accepted')
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Read together with Vasyl' }))
    expect(await screen.findByText('Friend', { exact: true })).toBeInTheDocument()
  })

  it('shows "Friend" when the API answers 409 (already friends)', async () => {
    api.friends.sendRequest.mockRejectedValue(new ApiError(409, 'Conflict'))
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Read together with Vasyl' }))
    expect(await screen.findByText('Friend', { exact: true })).toBeInTheDocument()
  })

  it('is not there for a guest, and not there when nobody has the book', async () => {
    auth.user = { id: 'g', isGuest: true }
    const { unmount } = renderCard()
    await screen.findByRole('heading', { name: 'E2E V2 sync' })
    expect(api.friends.listReaders).not.toHaveBeenCalled()
    unmount()

    auth.user = { id: 'u1', isGuest: false }
    api.friends.listReaders.mockResolvedValue([])
    renderCard()
    await screen.findByRole('heading', { name: 'E2E V2 sync' })
    await vi.waitFor(() => expect(api.friends.listReaders).toHaveBeenCalled())
    expect(screen.queryByText('Readers')).toBeNull()
  })
})
