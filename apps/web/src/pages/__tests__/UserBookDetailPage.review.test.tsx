import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const getUserBook = vi.fn()
const getBookInsights = vi.fn()
vi.mock('../../api/userBooks', () => ({
  getUserBook: (...a: unknown[]) => getUserBook(...a),
  deleteUserBook: vi.fn(),
  markUserBookComplete: vi.fn(), unmarkUserBookComplete: vi.fn(),
  getUserBookCoverUrl: (p: string) => p,
  getUserBookFileUrl: (id: string) => `/api/me/books/${id}/file`,
}))
vi.mock('@textstack/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@textstack/shared')>()),
  insightsApi: { getBookInsights: (...a: unknown[]) => getBookInsights(...a) },
}))
vi.mock('../../api/oauth', () => ({ listOAuthGrants: () => Promise.resolve([]) }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 'u1', isGuest: false } }) }))
vi.mock('../../context/LanguageContext', () => ({
  useLanguage: () => ({ language: 'en', getLocalizedPath: (p: string) => `/en${p}` }),
}))
vi.mock('../../components/SeoHead', () => ({ SeoHead: () => null }))
vi.mock('../../components/Footer', () => ({ Footer: () => null }))

import { UserBookDetailPage } from '../UserBookDetailPage'

const book = {
  id: 'bk', title: 'AI Engineering', author: 'Chip Huyen', description: null, language: 'en', genre: null,
  publishedYear: null, totalWordCount: null, status: 'Ready', hasOriginalPdf: false, errorMessage: null,
  coverPath: null, completedAt: null, hasFile: true,
  chapters: [
    { id: 'c1', chapterNumber: 1, slug: 'intro', title: 'Introduction', wordCount: null },
    { id: 'c2', chapterNumber: 2, slug: 'prompts', title: 'Prompt Engineering', wordCount: null },
  ],
}

describe('UserBookDetailPage progress', () => {
  it('server progress wins over this browser: Continue Reading + current chapter in the Assistant menu', async () => {
    localStorage.clear()
    getUserBook.mockResolvedValue({ ...book, atFraction: 0.64 })
    getBookInsights.mockResolvedValue([])
    render(
      <MemoryRouter initialEntries={['/en/library/my/bk']}>
        <Routes><Route path="/:lang/library/my/:id" element={<UserBookDetailPage />} /></Routes>
      </MemoryRouter>,
    )
    const cont = await screen.findByText('Continue Reading')
    expect(cont.closest('a')).toHaveAttribute('href', '/en/library/my/bk/read/prompts')
  })

  it('continues at the chapter that holds the place, by where the chapters start', async () => {
    const chapter = (slug: string, fraction: number) => ({ id: slug, chapterNumber: 0, slug, title: slug, wordCount: null, fraction })
    getUserBook.mockResolvedValue({ ...book, atFraction: 0.3,
      chapters: [chapter('cover', 0), chapter('preface', 0.02), chapter('one', 0.05), chapter('two', 0.5), chapter('index', 0.95)] })
    getBookInsights.mockResolvedValue([])
    render(
      <MemoryRouter initialEntries={['/en/library/my/bk']}>
        <Routes><Route path="/:lang/library/my/:id" element={<UserBookDetailPage />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('link', { name: 'Continue Reading' })).toHaveAttribute('href', '/en/library/my/bk/read/one')
  })

  it('chapters in one file share a start: the first of them, the one the chapter map shows (#2105)', async () => {
    const chapter = (slug: string, fraction: number, depth: number) => ({ id: slug, chapterNumber: 0, slug, title: slug, wordCount: null, fraction, depth })
    getUserBook.mockResolvedValue({ ...book, atFraction: 0.3,
      chapters: [chapter('one', 0.1, 0), chapter('two', 0.25, 0), chapter('two-a', 0.25, 1), chapter('two-b', 0.25, 1), chapter('three', 0.6, 0)] })
    getBookInsights.mockResolvedValue([])
    render(
      <MemoryRouter initialEntries={['/en/library/my/bk']}>
        <Routes><Route path="/:lang/library/my/:id" element={<UserBookDetailPage />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('link', { name: 'Continue Reading' })).toHaveAttribute('href', '/en/library/my/bk/read/two')
  })
})
