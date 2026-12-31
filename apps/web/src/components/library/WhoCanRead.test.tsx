import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ listGrants: vi.fn(), grant: vi.fn(), revoke: vi.fn(), GRANT_LIMIT: 5 }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), grantsApi: api }))
const auth = vi.hoisted(() => ({ user: { id: 'vasyl', isGuest: false } as { id: string; isGuest: boolean } | null }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: auth.user, isAuthenticated: auth.user !== null }) }))

import { ApiError } from '@textstack/shared'
import { BookActionMenu } from './BookActionMenu'
import type { UserBook } from '../../api/userBooks'

const book = (overrides: Partial<UserBook> = {}): UserBook => ({
  id: 'b1', title: 'E2E V2 sync', slug: '', language: 'en', author: null, description: null,
  coverPath: null, genre: null, status: 'Ready', errorMessage: null, chapterCount: 1,
  totalWordCount: null, createdAt: '', completedAt: null, progressPercent: 0,
  progressUpdatedAt: null, progressChapterSlug: null, sharedBy: null, ...overrides,
})
const friend = (userId: string, name: string, canRead = false) => ({ userId, name, avatarUrl: null, canRead, mode: canRead ? 'book' : null })

const openMenu = (b = book()) => {
  render(<MemoryRouter><BookActionMenu book={b} onChange={() => {}} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Options' }))
}
const openDialog = async () => {
  openMenu()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Who can read' }))
  return screen.findByRole('dialog', { name: 'Who can read' })
}

describe('"Who can read": the owner lets a friend read the book', () => {
  beforeEach(() => {
    auth.user = { id: 'vasyl', isGuest: false }
    api.listGrants.mockReset()
    api.grant.mockReset().mockResolvedValue(undefined)
    api.revoke.mockReset().mockResolvedValue(undefined)
  })

  it('a check lets Anya read the book, and an uncheck takes it back', async () => {
    api.listGrants.mockResolvedValue([friend('anya', 'Anya')])
    const dialog = await openDialog()
    const anya = await within(dialog).findByRole('checkbox', { name: 'Anya' })
    expect(anya).not.toBeChecked()
    expect(within(dialog).getByText(/you see each other's progress in it/)).toBeInTheDocument()

    fireEvent.click(anya)
    await vi.waitFor(() => expect(anya).toBeChecked())
    expect(api.grant).toHaveBeenCalledWith('b1', 'anya', 'book')

    fireEvent.click(anya)
    await vi.waitFor(() => expect(anya).not.toBeChecked())
    expect(api.revoke).toHaveBeenCalledWith('b1', 'anya')
  })

  it('a friend gets the book only until the owner chooses Read together, and the owner can change it back', async () => {
    api.listGrants.mockResolvedValue([friend('anya', 'Anya', true), friend('boris', 'Boris')])
    const dialog = await openDialog()
    const mode = await within(dialog).findByRole('combobox', { name: 'What Anya sees' })
    expect(mode).toHaveValue('book')
    expect(within(dialog).queryByRole('combobox', { name: 'What Boris sees' })).toBeNull()
    expect(within(dialog).getByText(/all that you add later/)).toBeInTheDocument()

    fireEvent.change(mode, { target: { value: 'together' } })
    await vi.waitFor(() => expect(mode).toHaveValue('together'))
    expect(api.grant).toHaveBeenLastCalledWith('b1', 'anya', 'together')

    await vi.waitFor(() => expect(mode).toBeEnabled())
    fireEvent.change(mode, { target: { value: 'book' } })
    await vi.waitFor(() => expect(mode).toHaveValue('book'))
    expect(api.grant).toHaveBeenLastCalledWith('b1', 'anya', 'book')
    expect(api.revoke).not.toHaveBeenCalled()
  })

  it('a failed change says so, and shows the mode that the server has', async () => {
    api.listGrants.mockResolvedValue([friend('anya', 'Anya', true)])
    api.grant.mockRejectedValue(new Error('offline'))
    const dialog = await openDialog()
    const mode = await within(dialog).findByRole('combobox', { name: 'What Anya sees' })
    fireEvent.change(mode, { target: { value: 'together' } })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That did not work. Try again.')
    expect(mode).toHaveValue('book')
    expect(api.listGrants).toHaveBeenCalledTimes(2)
  })

  it('at 5 readers says so, and the other friends cannot be checked', async () => {
    api.listGrants.mockResolvedValue([...['a', 'b', 'c', 'd', 'e'].map((id) => friend(id, `Friend ${id}`, true)), friend('anya', 'Anya')])
    const dialog = await openDialog()
    expect(await within(dialog).findByText('A book can have 5 readers at most.')).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'Anya' })).toBeDisabled()
    expect(within(dialog).getByRole('checkbox', { name: 'Friend a' })).toBeEnabled()
  })

  it('a 409 from the server shows the limit after the list comes again', async () => {
    const four = ['a', 'b', 'c', 'd'].map((id) => friend(id, `Friend ${id}`, true))
    api.listGrants
      .mockResolvedValueOnce([...four, friend('anya', 'Anya')])
      .mockResolvedValueOnce([...four, friend('e', 'Friend e', true), friend('anya', 'Anya')])
    api.grant.mockRejectedValue(new ApiError(409, 'grant_limit'))
    const dialog = await openDialog()
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Anya' }))
    expect(await within(dialog).findByText('A book can have 5 readers at most.')).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'Anya' })).not.toBeChecked()
  })

  it('a book with no file on the server asks to upload it first', async () => {
    api.listGrants.mockResolvedValue([friend('anya', 'Anya')])
    const noContent = new ApiError(404, 'no_content')
    noContent.body = { code: 'no_content', message: 'no bytes' }
    api.grant.mockRejectedValue(noContent)
    const dialog = await openDialog()
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Anya' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Upload the book to the server first.')
    expect(within(dialog).getByRole('checkbox', { name: 'Anya' })).not.toBeChecked()
  })

  it('with no friends tells the owner where to find them', async () => {
    api.listGrants.mockResolvedValue([])
    const dialog = await openDialog()
    const search = document.body.appendChild(Object.assign(document.createElement('input'), { className: 'library-search__input' }))
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Or find readers of a book on its card' }))
    // The sheet closes, and the library's search field takes the focus: the way to a book card.
    await vi.waitFor(() => expect(search).toHaveFocus())
    expect(screen.queryByRole('dialog', { name: 'Who can read' })).toBeNull()
    search.remove()
  })

  it('is not in the menu of a book a friend shares', () => {
    openMenu(book({ sharedBy: { userId: 'vasyl', name: 'Vasyl' } }))
    expect(screen.queryByRole('menuitem', { name: 'Who can read' })).toBeNull()
  })

  it('is not in the menu of a guest', () => {
    auth.user = { id: 'guest', isGuest: true }
    openMenu()
    expect(screen.queryByRole('menuitem', { name: 'Who can read' })).toBeNull()
  })
})
