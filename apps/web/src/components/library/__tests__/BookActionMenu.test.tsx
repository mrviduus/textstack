import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (k: string) => k, language: 'en' }),
}))
// Completion is the server's: the menu offers it to a reader with a session.
const auth = vi.hoisted(() => ({ isAuthenticated: true, user: null as { isGuest: boolean } | null }))
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../../../context/LanguageContext', () => ({
  useLanguage: () => ({ language: 'en' }),
}))

const markComplete = vi.fn(async (_id: string) => {})
const unmarkComplete = vi.fn(async (_id: string) => {})
const del = vi.fn(async (_id: string) => {})

vi.mock('../../../api/userBooks', () => ({
  markUserBookComplete: (id: string) => markComplete(id),
  unmarkUserBookComplete: (id: string) => unmarkComplete(id),
  deleteUserBook: (id: string) => del(id),
}))

const kindle = vi.hoisted(() => ({
  getAddress: vi.fn(async () => 'me@kindle.com' as string | null),
  setAddress: vi.fn(async (a: string) => a),
  send: vi.fn(async (_id: string) => {}),
}))
vi.mock('@textstack/shared', async (importOriginal) => {
  const real = await importOriginal<typeof import('@textstack/shared')>()
  return { ...real, kindleApi: { ...real.kindleApi, ...kindle } }
})

import { ApiError } from '@textstack/shared'
import { BookActionMenu } from '../BookActionMenu'
import type { UserBook } from '../../../api/userBooks'

afterEach(() => { cleanup(); markComplete.mockClear(); unmarkComplete.mockClear(); del.mockClear() })

const wrap = (node: React.ReactElement) =>
  render(<MemoryRouter>{node}</MemoryRouter>)

const ub = (overrides: Partial<UserBook> = {}): UserBook => ({
  id: 'u1', title: 'Upload', slug: 'u', language: 'en', author: null, description: null,
  coverPath: null, genre: null, status: 'Ready', errorMessage: null, chapterCount: 1,
  totalWordCount: 100, createdAt: '', completedAt: null, progressPercent: 0,
  progressUpdatedAt: null, progressChapterSlug: null, ...overrides,
})

describe('BookActionMenu', () => {
  it('a Ready book offers view, share, mark finished and delete', () => {
    wrap(<BookActionMenu book={ub()} onChange={() => {}} />)
    fireEvent.click(screen.getByLabelText('library.actions.menu'))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual([
      'library.actions.viewDetails', 'library.sendTo.button', 'library.actions.markFinished', 'library.actions.delete',
    ])
  })

  it('no session: no mark item (completion is the server\'s)', () => {
    auth.isAuthenticated = false
    try {
      wrap(<BookActionMenu book={ub()} onChange={() => {}} />)
      fireEvent.click(screen.getByLabelText('library.actions.menu'))
      expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['library.actions.viewDetails', 'library.sendTo.button', 'library.actions.delete'])
    } finally {
      auth.isAuthenticated = true
    }
  })

  it('a book a friend shares: the warning says only the owner can let the reader read it again', () => {
    wrap(<BookActionMenu book={ub({ sharedBy: { userId: 'o1', name: 'Ann' } })} onChange={() => {}} />)
    fireEvent.click(screen.getByLabelText('library.actions.menu'))
    fireEvent.click(screen.getByText('library.actions.delete'))
    expect(screen.getByText(/confirmDeleteBodyShared/)).toBeInTheDocument()
  })

  it('Share opens a sheet with the link of the book; the book page has its own button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      wrap(<BookActionMenu book={ub()} onChange={() => {}} />)
      fireEvent.click(screen.getByLabelText('library.actions.menu'))
      fireEvent.click(screen.getByRole('menuitem', { name: 'library.sendTo.button' }))
      expect(screen.getByRole('dialog', { name: 'library.sendTo.button' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('menuitem', { name: 'library.sendTo.copy' }))
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('library.sendTo.copied'))
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/en/catalog/books?title=Upload'))
      expect(screen.queryByRole('dialog')).toBeNull()
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard')
    }
    cleanup()
    wrap(<BookActionMenu book={ub()} onChange={() => {}} onPage />)
    fireEvent.click(screen.getByLabelText('library.actions.menu'))
    expect(screen.queryByText('library.sendTo.button')).toBeNull()
  })

  it('a Failed book offers delete only', () => {
    wrap(<BookActionMenu book={ub({ status: 'Failed' })} onChange={() => {}} />)
    fireEvent.click(screen.getByLabelText('library.actions.menu'))
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['library.actions.delete'])
  })

  it('finished book toggles label to "Mark unfinished"', () => {
    wrap(<BookActionMenu book={ub({ completedAt: '2026-01-01' })} onChange={() => {}} />)
    fireEvent.click(screen.getByLabelText('library.actions.menu'))
    expect(screen.getByText('library.actions.markUnfinished')).toBeInTheDocument()
  })
})

describe('Send to Kindle', () => {
  afterEach(() => {
    auth.user = null
    kindle.getAddress.mockClear(); kindle.setAddress.mockClear(); kindle.send.mockReset()
  })

  const openMenu = (overrides: Partial<UserBook> = {}) => {
    wrap(<BookActionMenu book={ub({ fileFormat: 'epub', ...overrides })} onChange={() => {}} />)
    fireEvent.click(screen.getByLabelText('library.actions.menu'))
  }

  it('an account sees the item; a guest does not', () => {
    auth.user = { isGuest: true }
    openMenu()
    expect(screen.queryByText('library.kindle.send')).toBeNull()
    cleanup()
    auth.user = { isGuest: false }
    openMenu()
    expect(screen.getByRole('menuitem', { name: 'library.kindle.send' })).not.toHaveAttribute('aria-disabled')
  })

  it('a MOBI book: the item is off and says why', () => {
    auth.user = { isGuest: false }
    openMenu({ fileFormat: 'mobi' })
    const item = screen.getByRole('menuitem', { name: 'library.kindle.send' })
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveAttribute('title', 'library.kindle.formatOnly')
    fireEvent.click(item)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('the sheet fills in the saved address, saves a new one, sends, and the menu says it is sent', async () => {
    auth.user = { isGuest: false }
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'library.kindle.send' }))
    const field = screen.getByLabelText('library.kindle.address') as HTMLInputElement
    await waitFor(() => expect(field.value).toBe('me@kindle.com'))
    fireEvent.change(field, { target: { value: ' New@Kindle.com ' } })
    fireEvent.click(screen.getByRole('button', { name: 'library.kindle.submit' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('library.kindle.sent'))
    expect(kindle.setAddress).toHaveBeenCalledWith('new@kindle.com')
    expect(kindle.send).toHaveBeenCalledWith('u1')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('the same address is not saved again', async () => {
    auth.user = { isGuest: false }
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'library.kindle.send' }))
    await waitFor(() => expect((screen.getByLabelText('library.kindle.address') as HTMLInputElement).value).toBe('me@kindle.com'))
    fireEvent.click(screen.getByRole('button', { name: 'library.kindle.submit' }))
    await waitFor(() => expect(kindle.send).toHaveBeenCalled())
    expect(kindle.setAddress).not.toHaveBeenCalled()
  })

  it('an error code shows its message, and the sheet stays open', async () => {
    auth.user = { isGuest: false }
    const err = new ApiError(413, 'file_too_large')
    err.body = { error: 'file_too_large' }
    kindle.send.mockRejectedValueOnce(err)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'library.kindle.send' }))
    await waitFor(() => expect((screen.getByLabelText('library.kindle.address') as HTMLInputElement).value).toBe('me@kindle.com'))
    fireEvent.click(screen.getByRole('button', { name: 'library.kindle.submit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('library.kindle.errors.file_too_large')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
