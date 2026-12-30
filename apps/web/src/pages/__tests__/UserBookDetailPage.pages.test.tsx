import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

// --- Mocks -----------------------------------------------------------------
const getUserBook = vi.fn()
let user = { id: 'u1', isGuest: false }

vi.mock('../../api/userBooks', () => ({
  getUserBook: (...a: unknown[]) => getUserBook(...a),
  deleteUserBook: vi.fn(),
  markUserBookComplete: vi.fn(),
  unmarkUserBookComplete: vi.fn(),
  getUserBookCoverUrl: (p: string) => p,
  getUserBookFileUrl: (id: string) => `/api/me/books/${id}/file`,
}))

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user }),
}))
const useBookReviews = vi.fn((_target: unknown) => ({ reviews: [], insights: [] }))
vi.mock('../../hooks/useBookReviews', () => ({ useBookReviews: (t: unknown) => useBookReviews(t), currentReviewChapter: () => null }))
vi.mock('../../context/LanguageContext', () => ({
  useLanguage: () => ({ language: 'en' }),
}))
// Keep useTranslation real (reads en.json) but stub the heavy view chrome.
vi.mock('../../components/SeoHead', () => ({ SeoHead: () => null }))
vi.mock('../../components/Footer', () => ({ Footer: () => null }))

import { UserBookDetailPage } from '../UserBookDetailPage'
import { emitDataChange } from '../../lib/dataEvents'

const baseBook = {
  id: 'bk-1',
  title: 'Test Book',
  author: null,
  description: null,
  language: 'en',
  genre: null,
  publishedYear: null,
  totalWordCount: null,
  status: 'Processing' as const,
  hasOriginalPdf: false,
  errorMessage: null,
  coverPath: null,
  completedAt: null,
  chapters: [],
}

const pageAt = (tab: string) => (
    <MemoryRouter initialEntries={[`/en/library/my/bk-1?tab=${tab}`]}>
      <Routes>
        <Route path="/:lang/library/my/:id" element={<UserBookDetailPage />} />
      </Routes>
    </MemoryRouter>
)
const renderPage = (tab = 'about') => render(pageAt(tab))

describe('UserBookDetailPage page count', () => {
  it.each([
    [{ pageCount: 1 }, '1 page'],
    [{ totalWordCount: 100 }, '~1 page'],
    [{ pageCount: 15, totalWordCount: 8250 }, '15 pages'],
    [{ totalWordCount: 8250 }, '~33 pages'],
  ])('PDF-2: %o shows "%s"', async (fields, label) => {
    getUserBook.mockResolvedValue({ ...baseBook, ...fields })
    renderPage()
    expect(await screen.findByText(label)).toBeInTheDocument()
  })
})

describe('UserBookDetailPage on Android (#2088)', () => {
  const ready = { ...baseBook, status: 'Ready' as const, hasFile: true }

  it('shows the page of the phone while its chapters wait for the server', async () => {
    getUserBook.mockImplementation((_id, show) => { show(ready, true); return new Promise(() => {}) })
    renderPage('chapters')
    expect(await screen.findByText('Test Book')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start Reading' })).toBeInTheDocument()
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Loading...')
  })

  it('reads the page again after a sync; a failed read keeps it, a book that is gone does not stay', async () => {
    getUserBook.mockReset().mockResolvedValue(ready)
    renderPage()
    await screen.findByText('Test Book')
    getUserBook.mockResolvedValue({ ...ready, title: 'New title' })
    act(() => emitDataChange('sync'))
    await screen.findByText('New title')
    getUserBook.mockRejectedValue(new Error('no network'))
    await act(async () => emitDataChange('sync'))
    expect(screen.getByText('New title')).toBeInTheDocument()
    getUserBook.mockRejectedValue(Object.assign(new Error('Book not found'), { status: 404 }))
    act(() => emitDataChange('sync'))
    expect(await screen.findByText('Book not found')).toBeInTheDocument()
  })
})

describe('UserBookDetailPage menu', () => {
  it.each([
    ['their own book', null, 1],
    ["a friend's book", { userId: 'u2', name: 'Vasyl' }, 0],
  ])('Download in the menu of %s: %o', async (_, sharedBy, count) => {
    getUserBook.mockReset().mockResolvedValue({ ...baseBook, status: 'Ready', hasFile: true, sharedBy })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Options' }))
    expect(screen.getByRole('menuitem', { name: 'Contents' })).toBeInTheDocument()
    expect(screen.queryAllByRole('menuitem', { name: 'Download the file' })).toHaveLength(count)
  })
})

describe('UserBookDetailPage', () => {
  it('another account never sees the page of the one before, also when its own read fails', async () => {
    getUserBook.mockReset().mockResolvedValue({ ...baseBook, title: 'Secret' })
    const { rerender } = renderPage()
    await screen.findByText('Secret')
    getUserBook.mockRejectedValue(new Error('no network'))
    user = { id: 'u2', isGuest: false }
    rerender(pageAt('about'))
    expect(await screen.findByText('no network')).toBeInTheDocument()
    expect(screen.queryByText('Secret')).toBeNull()
    user = { id: 'u1', isGuest: false }
  })

  it('a book with its file and no Contents shows its insights on the Notes tab, from the assistant, in one list', async () => {
    getUserBook.mockResolvedValue({ ...baseBook, status: 'Ready', hasFile: true })
    useBookReviews.mockReturnValue({ reviews: [], insights: [{
      id: 'i1', editionId: null, userBookId: 'bk-1', chapterSlug: null, chapterNumber: null, chapterTitle: null,
      text: 'The pond is a mirror.', question: null, source: 'mcp', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    }] } as never)
    renderPage('notes')
    await screen.findByText('Test Book')
    expect(screen.queryByRole('heading', { name: 'The whole book' })).toBeNull()
    expect(screen.getByText('The pond is a mirror.')).toBeInTheDocument()
    expect(screen.getByText('From the assistant')).toBeInTheDocument()
    expect(useBookReviews).toHaveBeenLastCalledWith({ userBookId: 'bk-1' })
  })

  it('a Ready book with no chapter offers no "Mark as read" (nothing to write completion on)', async () => {
    getUserBook.mockResolvedValue({ ...baseBook, status: 'Ready', chapters: [] })
    renderPage()
    await screen.findByText('Test Book')
    expect(screen.queryByText('Mark as read')).toBeNull()
  })

  // Review #1361: the reader reads the raw file, so the extraction's state does not gate it; the file's bytes do.
  it.each([['Processing', true, 1], ['Failed', true, 1], ['Ready', false, 0], ['Failed', false, 0]] as const)('a %s book, file in %s, offers Start Reading %i times', async (status, hasFile, shown) => {
    getUserBook.mockResolvedValue({ ...baseBook, status, chapters: [], hasFile })
    renderPage()
    await screen.findByText('Test Book')
    const links = screen.queryAllByRole('link', { name: 'Start Reading' })
    expect(links).toHaveLength(shown)
    if (shown) expect(links[0]).toHaveAttribute('href', '/en/library/my/bk-1/read')
  })

  // The server's chapter split is not the book's contents; one Contents link (the book's menu, #1953) opens the reader's own.
  it('one Contents link into the reader, no server chapter list', async () => {
    getUserBook.mockResolvedValue({ ...baseBook, status: 'Ready', hasFile: true, chapters: [{ id: 'c1', chapterNumber: 1, slug: '', title: 'The Pond', wordCount: null }] })
    renderPage()
    await screen.findAllByRole('link', { name: /Reading/ })
    expect(screen.queryByRole('link', { name: /The Pond/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Options' }))
    expect(screen.getByRole('menuitem', { name: 'Contents' }).getAttribute('href')).toMatch(/\/read\?contents=1$/)
  })
})
