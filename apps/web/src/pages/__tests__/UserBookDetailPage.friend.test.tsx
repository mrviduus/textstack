import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { ApiError, type SharedMaterials } from '@textstack/shared'

const getUserBook = vi.fn()
const getSharedMaterials = vi.fn()
vi.mock('../../api/userBooks', () => ({
  getUserBook: (...a: unknown[]) => getUserBook(...a),
  getUserBookCoverUrl: (p: string) => p,
  getUserBookFileUrl: (id: string) => `/api/me/books/${id}/file`,
}))
vi.mock('@textstack/shared', async (importOriginal) => {
  const real = await importOriginal<typeof import('@textstack/shared')>()
  return {
    ...real,
    insightsApi: { getBookInsights: () => Promise.resolve([]) },
    questionCardsApi: { ...real.questionCardsApi, listCards: () => Promise.resolve([]) },
    grantsApi: { ...real.grantsApi, getSharedMaterials: (...a: unknown[]) => getSharedMaterials(...a) },
  }
})
vi.mock('../../api/oauth', () => ({ listOAuthGrants: () => Promise.resolve([]) }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 'anya', isGuest: false } }) }))
vi.mock('../../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', getLocalizedPath: (p: string) => `/en${p}` }) }))
vi.mock('../../components/SeoHead', () => ({ SeoHead: () => null }))

import { UserBookDetailPage } from '../UserBookDetailPage'

const book = {
  id: 'bk', title: 'Dune', author: null, description: null, language: 'en', genre: null, publishedYear: null, totalWordCount: null,
  status: 'Ready', hasOriginalPdf: false, errorMessage: null, coverPath: null, completedAt: null, hasFile: true,
  sharedBy: { userId: 'vasyl', name: 'Vasyl' },
  chapters: [{ id: 'c1', chapterNumber: 1, slug: 'toc-1', title: 'Arrakis', wordCount: null, fraction: 0, depth: 0 }],
}
const at = '2026-12-30T10:00:00Z'
const materials: SharedMaterials = {
  highlights: [{ id: 'h1', selectedText: 'Fear is the mind-killer', noteText: 'Read it again', color: 'green', cfi: null, createdAt: at }],
  notes: [{ id: 'n1', chapterKey: 'toc-1', text: 'The desert is a character', source: 'reader', createdAt: at }],
  flashcards: [{ id: 'f1', chapterKey: null, question: 'Who rules Arrakis?', answer: 'The Atreides', createdAt: at }],
}
const show = (tab = '') => render(
  <MemoryRouter initialEntries={[`/en/library/my/bk${tab}`]}>
    <Routes><Route path="/:lang/library/my/:id" element={<UserBookDetailPage />} /></Routes>
  </MemoryRouter>,
)

describe('UserBookDetailPage of a friend\'s book', () => {
  beforeEach(() => { getSharedMaterials.mockReset(); getUserBook.mockReset().mockResolvedValue(book) })

  it('the tab "From Vasyl" shows his materials under his name, with nothing to change', async () => {
    getSharedMaterials.mockResolvedValue(materials)
    show()
    fireEvent.click(await screen.findByRole('tab', { name: 'From Vasyl' }))

    const panel = screen.getByRole('tabpanel')
    for (const text of ['Fear is the mind-killer', 'Read it again', 'The desert is a character', 'Who rules Arrakis?', 'The Atreides']) {
      expect(panel).toHaveTextContent(text)
    }
    expect(panel).not.toHaveTextContent('Your note')
    // Only "Block or report": nothing here changes his materials.
    expect([...panel.querySelectorAll('button, textarea, input')].map((e) => e.getAttribute('aria-label'))).toEqual(['Block or report Vasyl'])
  })

  it('a book-only share has no such tab, and its address shows the chapters', async () => {
    getSharedMaterials.mockRejectedValue(new ApiError(404, 'not_found'))
    show('?tab=friend')
    expect(await screen.findByRole('tab', { name: 'Chapters' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: 'From Vasyl' })).toBeNull()
  })

  it('the owner closes the materials: they go when the reader changes the tab', async () => {
    getSharedMaterials.mockResolvedValue(materials)
    show()
    const tab = await screen.findByRole('tab', { name: 'From Vasyl' })
    getSharedMaterials.mockRejectedValue(new ApiError(404, 'not_found'))
    fireEvent.click(tab)
    await waitFor(() => expect(screen.queryByText('Fear is the mind-killer')).toBeNull())
    expect(screen.queryByRole('tab', { name: 'From Vasyl' })).toBeNull()
  })

  it('the reader writes own notes and flashcards on it', async () => {
    getSharedMaterials.mockRejectedValue(new ApiError(404, 'not_found'))
    show('?tab=notes')
    expect(await screen.findByRole('button', { name: 'Write a note' })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'Review' }))
    expect(await screen.findByRole('button', { name: 'Add a flashcard' })).toBeVisible()
  })

  it('an own book asks for no materials', async () => {
    getUserBook.mockResolvedValue({ ...book, sharedBy: null })
    show()
    await screen.findByRole('tab', { name: 'Chapters' })
    expect(getSharedMaterials).not.toHaveBeenCalled()
  })
})
