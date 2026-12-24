import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  withoutSession: true,
  getUserBooks: vi.fn(),
  getUserTags: vi.fn(),
  search: vi.fn(),
  listWishlist: vi.fn(),
  auth: {
    isAuthenticated: false, isLoading: false, user: null as { id: string; isGuest: boolean } | null,
    openAuthModal: vi.fn(), ensureSession: vi.fn(),
  },
}))
vi.mock('../../platform', () => ({
  platform: { library: { get withoutSession() { return state.withoutSession }, getUserBooks: (show?: unknown) => state.getUserBooks(show), getUserTags: () => state.getUserTags() } },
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
import { emitDataChange } from '../../lib/dataEvents'
import { CatalogSearchPage } from '../CatalogSearchPage'
import { invalidateUserTagsCache } from '../../hooks/useUserTags'

const book = { id: 'b1', title: 'Dune Messiah', author: 'Frank Herbert', tags: [], status: 'Ready', progressPercent: 0.42, createdAt: '2026-11-01T00:00:00Z' }
const dune = { workKey: 'OL1W', title: 'Dune', author: 'Frank Herbert', coverId: null, firstPublishYear: 1965 }

const open = (url = '/en/library') => render(
  <MemoryRouter initialEntries={[url]}>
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
    state.getUserTags.mockReset().mockResolvedValue([])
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

  it('shows the list this tab knows at once, and an older answer does not bring a deleted book back', async () => {
    const answers: ((books: unknown[]) => void)[] = []
    state.getUserBooks.mockImplementation((show: (books: unknown[]) => void) => { if (!answers.length) show([book]); return new Promise((r) => { answers.push(r) }) })
    open()
    expect(await screen.findAllByText('Dune Messiah')).not.toHaveLength(0)
    act(() => emitDataChange('user-books')) // deleted: the list is asked again
    await act(async () => { answers[1]([]); answers[0]([book]) })
    expect(screen.queryByText('Dune Messiah')).toBeNull()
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

  it('treats "tag:" as words now, so Enter searches Open Library for them', async () => {
    open()
    await screen.findAllByText('Dune Messiah')
    fireEvent.change(field(), { target: { value: 'tag:scifi' } })
    expect(await screen.findByRole('button', { name: 'Search Open Library for “tag:scifi”' })).toBeInTheDocument()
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

  describe('shelves (#2002)', () => {
    const ddia = { ...book, id: 'b2', title: 'Designing Data-Intensive Applications', author: 'Martin Kleppmann', tags: ['Software Engineering'] }
    const plato = { ...book, id: 'b3', title: 'The Republic', author: 'Plato', tags: ['Philosophy'] }
    beforeEach(() => {
      state.getUserBooks.mockResolvedValue([book, ddia, plato])
      state.getUserTags.mockResolvedValue([{ tag: 'Philosophy', count: 1 }, { tag: 'Software Engineering', count: 1 }])
      invalidateUserTagsCache()
    })

    it('a shelf of two words shows its books, and no search starts', async () => {
      open('/en/library?tag=Software%20Engineering')
      await screen.findAllByText('Designing Data-Intensive Applications')
      await new Promise((r) => setTimeout(r, 200))
      expect(screen.queryByText('The Republic')).toBeNull()
      expect(screen.queryByText('Dune Messiah')).toBeNull()
      expect(field()).toHaveValue('')
      expect(screen.queryByRole('button', { name: /Search Open Library/ })).toBeNull()
    })

    it('a change of shelf keeps the search field as it was', async () => {
      open('/en/library?tag=Software%20Engineering')
      await screen.findAllByText('Designing Data-Intensive Applications')
      fireEvent.click(await screen.findByRole('button', { name: 'Philosophy' }))
      expect(await screen.findByText('The Republic')).toBeInTheDocument()
      await new Promise((r) => setTimeout(r, 200))
      expect(screen.queryByText('Designing Data-Intensive Applications')).toBeNull()
      expect(field()).toHaveValue('')
    })

    it('Clear leaves a shelf that no book has now', async () => {
      open('/en/library?tag=Gone')
      fireEvent.click(await screen.findByRole('button', { name: 'Clear filter' }))
      expect(await screen.findByText('The Republic')).toBeInTheDocument()
    })

    it('a search covers the whole library, also with a shelf chosen', async () => {
      open('/en/library?tag=Philosophy')
      await screen.findAllByText('The Republic')
      fireEvent.change(field(), { target: { value: 'kleppmann' } })
      expect(await screen.findByRole('heading', { name: 'In your library (1)' })).toBeInTheDocument()
      expect(screen.getByText(/Designing Data-Intensive Applications/)).toBeInTheDocument()
    })
  })
})
