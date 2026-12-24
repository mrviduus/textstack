import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { UserBook } from '../../../api/userBooks'

vi.mock('../BookActionMenu', () => ({ BookActionMenu: () => null }))

import { UploadBookListItem } from '../UploadBookListItem'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const book = (over: Partial<UserBook>) => ({
  id: 'pdf-1', title: 'My PDF', status: 'Ready', chapterCount: 0, coverPath: null,
  completedAt: null, progressPercent: 0.42, progressUpdatedAt: null, progressChapterSlug: null,
  ...over,
}) as UserBook

const renderRow = (b: UserBook) => render(
  <MemoryRouter>
    <UploadBookListItem book={b} language="en" highlighted={false} onChange={() => {}} t={k => k} />
  </MemoryRouter>,
)

// ADR-033: a book is readable when its file's bytes are in, whatever the server extracted.
describe('UploadBookListItem', () => {
  it('a PDF with its file is a live link', () => {
    renderRow(book({ hasOriginalPdf: true }))
    expect(screen.getByText('My PDF').closest('a')?.getAttribute('href')).toBe('/en/library/my/pdf-1')
    expect(screen.getByText('library.continue').getAttribute('href')).toBe('/en/library/my/pdf-1/read')
  })

  it('a book whose file bytes are gone is not clickable', () => {
    renderRow(book({ status: 'Failed' }))
    expect(screen.getByText('My PDF').closest('a')).toBeNull()
  })

  // #2084: the Android app lists every book with no network, also the ones it cannot open now.
  it('with no network, a book that is not on the phone says so and does not open; a downloaded one opens', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    renderRow(book({ onDevice: false }))
    expect(screen.getByText('library.needsNetwork')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
    cleanup()
    renderRow(book({ onDevice: true }))
    expect(screen.queryByText('library.needsNetwork')).toBeNull()
    expect(screen.getByText('My PDF').closest('a')).not.toBeNull()
  })

  // #2076: a library of 200 books sent 200 cover requests at once.
  it('the cover loads only when the row comes near the screen', () => {
    renderRow(book({ coverPath: '/api/cover.jpg' }))
    expect(screen.getByRole('img', { name: 'My PDF' }).getAttribute('loading')).toBe('lazy')
  })
})
