import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: { id: 'u1', isGuest: false } as { id: string; isGuest: boolean } | null }))
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: auth.user !== null, isLoading: false, user: auth.user, openAuthModal: vi.fn() }),
}))
const api = vi.hoisted(() => ({
  catalog: { search: vi.fn(), listWishlist: vi.fn(), addToWishlist: vi.fn(), removeFromWishlist: vi.fn() },
  friends: { countReaders: vi.fn() },
}))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), catalogApi: api.catalog, searchApi: api.catalog, friendsApi: api.friends }))

import { CatalogSearchPage } from './CatalogSearchPage'

const dune = { workKey: 'OL1W', title: 'Dune', author: 'Frank Herbert', coverId: null, firstPublishYear: 1965 }
const emma = { workKey: 'OL2W', title: 'Emma', author: 'Jane Austen', coverId: null, firstPublishYear: 1815 }

const renderSearch = () => render(
  <MemoryRouter initialEntries={['/catalog?q=books']}>
    <Routes><Route path="/catalog" element={<CatalogSearchPage />} /></Routes>
  </MemoryRouter>,
)

describe('The reader searches Open Library and sees who reads each book', () => {
  beforeEach(() => {
    auth.user = { id: 'u1', isGuest: false }
    api.catalog.search.mockReset().mockResolvedValue([dune, emma])
    api.catalog.listWishlist.mockReset().mockResolvedValue([])
    api.catalog.addToWishlist.mockReset().mockResolvedValue({ id: 'w1', ...dune, createdAt: '' })
    api.catalog.removeFromWishlist.mockReset().mockResolvedValue(undefined)
    api.friends.countReaders.mockReset().mockResolvedValue([
      { workKey: 'OL1W', readers: 3, friends: 0 },
      { workKey: 'OL2W', readers: 0, friends: 0 },
    ])
  })

  it('shows the readers of a book, and nothing for a book with no readers', async () => {
    renderSearch()
    expect(await screen.findByText('3 readers')).toBeInTheDocument()
    expect(api.friends.countReaders).toHaveBeenCalledOnce()
    expect(api.friends.countReaders).toHaveBeenCalledWith([dune, emma])
    const rows = screen.getAllByRole('listitem')
    expect(rows[1]).not.toHaveTextContent('reader')
  })

  it('names the friends first when friends read the book', async () => {
    api.friends.countReaders.mockResolvedValue([{ workKey: 'OL1W', readers: 3, friends: 1 }, { workKey: 'OL2W', readers: 1, friends: 0 }])
    renderSearch()
    expect(await screen.findByText('1 friend · 3 readers')).toBeInTheDocument()
    expect(screen.getByText('1 reader')).toBeInTheDocument()
  })

  it('shows the results with no counts when the counts call fails', async () => {
    api.friends.countReaders.mockRejectedValue(new Error('offline'))
    renderSearch()
    expect(await screen.findByText('Dune')).toBeInTheDocument()
    await vi.waitFor(() => expect(api.friends.countReaders).toHaveBeenCalled())
    expect(screen.queryByText(/readers?$/)).toBeNull()
  })

  it('the quick button adds the book to "Want to read" and takes it out again', async () => {
    renderSearch()
    const want = await screen.findByRole('button', { name: 'Want to read Dune' })
    expect(want).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(want)
    await vi.waitFor(() => expect(want).toHaveAttribute('aria-pressed', 'true'))
    expect(want).toHaveTextContent('✓')
    expect(api.catalog.addToWishlist).toHaveBeenCalledWith(dune)
    fireEvent.click(want)
    await vi.waitFor(() => expect(want).toHaveAttribute('aria-pressed', 'false'))
    expect(api.catalog.removeFromWishlist).toHaveBeenCalledWith('w1')
  })

  it('a book already in "Want to read" shows a check', async () => {
    api.catalog.listWishlist.mockResolvedValue([{ id: 'w2', ...emma, createdAt: '' }])
    renderSearch()
    const want = await screen.findByRole('button', { name: 'Want to read Emma' })
    await vi.waitFor(() => expect(want).toHaveAttribute('aria-pressed', 'true'))
  })

  it('a guest sees no counts, but gets the quick button', async () => {
    auth.user = { id: 'g', isGuest: true }
    renderSearch()
    expect(await screen.findByRole('button', { name: 'Want to read Dune' })).toBeInTheDocument()
    expect(api.friends.countReaders).not.toHaveBeenCalled()
    expect(screen.queryByText('3 readers')).toBeNull()
  })
})
