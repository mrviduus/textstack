import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  withoutSession: true,
  getUserBooks: vi.fn(),
  search: vi.fn(),
  listWishlist: vi.fn(),
  auth: {
    isAuthenticated: false, isLoading: false, user: null as { id: string; isGuest: boolean } | null,
    openAuthModal: vi.fn(), ensureSession: vi.fn(),
  },
}))
vi.mock('../../platform', () => ({
  platform: { library: { get withoutSession() { return state.withoutSession }, getUserBooks: () => state.getUserBooks() } },
}))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => state.auth }))
vi.mock('@textstack/shared', async (original) => ({
  ...(await original<object>()),
  catalogApi: { listWishlist: state.listWishlist },
  searchApi: { search: state.search },
}))
vi.mock('../../components/SeoHead', () => ({ SeoHead: () => null }))
vi.mock('../../components/library/LibrarySidebar', () => ({ LibrarySidebar: () => null }))
vi.mock('../../components/library/UploadBookListItem', () => ({
  UploadBookListItem: ({ book, chip }: { book: { title: string }; chip?: string }) => <p>{book.title}{chip && ` · ${chip}`}</p>,
}))

import { LibraryPage } from '../LibraryPage'
import { CatalogSearchPage } from '../CatalogSearchPage'

const book = { id: 'b1', title: 'Dune Messiah', author: 'Frank Herbert', tags: [], status: 'Ready', progressPercent: 0.42, createdAt: '2026-11-01T00:00:00Z' }
const dune = { workKey: 'OL1W', title: 'Dune', author: 'Frank Herbert', coverId: null, firstPublishYear: 1965 }

const open = () => render(
  <MemoryRouter initialEntries={['/en/library']}>
    <Routes>
      <Route path="/en/library" element={<LibraryPage />} />
      <Route path="/en/catalog" element={<CatalogSearchPage />} />
    </Routes>
  </MemoryRouter>,
)
const field = () => screen.getByRole('searchbox', { name: 'Search books' })

describe('one search field for the library and Open Library', () => {
  beforeEach(() => {
    state.withoutSession = true
    state.getUserBooks.mockReset().mockResolvedValue([book])
    state.search.mockReset().mockResolvedValue([dune])
    state.listWishlist.mockReset().mockResolvedValue([])
    state.auth.isAuthenticated = false
    state.auth.user = null
    // A search starts a guest session first, as an upload does.
    state.auth.ensureSession.mockReset().mockImplementation(async () => {
      state.auth.isAuthenticated = true
      state.auth.user = { id: 'g1', isGuest: true }
      return true
    })
  })

  it('shows the own books that match, with their state, and a row that searches Open Library', async () => {
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.change(field(), { target: { value: 'dune' } })
    expect(await screen.findByRole('heading', { name: 'In your library (1)' })).toBeInTheDocument()
    expect(screen.getByText('Dune Messiah · Reading 42%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Search Open Library for “dune”' })).toBeInTheDocument()
  })

  it('hides "In your library" when no own book matches, and keeps the Open Library row', async () => {
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.change(field(), { target: { value: 'solaris' } })
    expect(await screen.findByRole('button', { name: 'Search Open Library for “solaris”' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /In your library/ })).toBeNull()
  })

  it('Enter starts a guest session, then opens the Open Library results for the words', async () => {
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.change(field(), { target: { value: '  dune ' } })
    fireEvent.submit(field())
    expect(await screen.findByRole('link', { name: /Dune.*Frank Herbert/ })).toBeInTheDocument()
    expect(state.auth.ensureSession).toHaveBeenCalledTimes(1)
    expect(state.search).toHaveBeenCalledWith('dune')
  })

  it('keeps the normal library for a tag alone, and Enter does not search Open Library', async () => {
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.change(field(), { target: { value: 'tag:scifi' } })
    fireEvent.submit(field())
    await new Promise((r) => setTimeout(r, 200))
    expect(screen.getByRole('tab', { name: /All/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Search Open Library/ })).toBeNull()
    expect(state.auth.ensureSession).not.toHaveBeenCalled()
  })

  it('stays in the library and says so when no session can start', async () => {
    state.auth.ensureSession.mockResolvedValue(false)
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.change(field(), { target: { value: 'dune' } })
    fireEvent.submit(field())
    fireEvent.submit(field())
    expect(await screen.findByText('Open Library does not answer. Try again later.')).toBeInTheDocument()
    expect(state.auth.ensureSession).toHaveBeenCalledTimes(1)
    expect(state.search).not.toHaveBeenCalled()
  })

  it('shows the normal list at once when the reader clears the field, and keeps its rows mounted', async () => {
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.change(field(), { target: { value: 'dune' } })
    await screen.findByRole('heading', { name: 'In your library (1)' })
    fireEvent.change(field(), { target: { value: '' } })
    // The typed text chooses the view, not the debounced one: the row that shows now must stay mounted.
    // (findBy, not getBy: the query goes through the router, which can take a tick on a busy machine.)
    await screen.findByRole('tab', { name: /All/ })
    const rows = screen.getAllByText('Dune Messiah')
    const row = rows[rows.length - 1]
    await new Promise((r) => setTimeout(r, 300))
    expect(row.isConnected).toBe(true)
  })

  it('does nothing on Enter in an empty field', async () => {
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.submit(field())
    expect(state.auth.ensureSession).not.toHaveBeenCalled()
    expect(field()).toBeInTheDocument()
  })
})
