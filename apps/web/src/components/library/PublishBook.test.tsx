import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getProfile: vi.fn(), publish: vi.fn(), unpublish: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), profilesApi: api }))
const auth = vi.hoisted(() => ({ user: null as { id: string; name: string; picture: null; isGuest: boolean } | null }))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: auth.user, isAuthenticated: auth.user !== null }) }))

import { ApiError } from '@textstack/shared'
import { BookActionMenu, type MenuBook } from './BookActionMenu'

const book = (overrides: Partial<MenuBook> = {}): MenuBook => ({
  id: 'b1', title: 'Dune', author: 'Frank Herbert', coverPath: null, status: 'Ready', chapterCount: 1, completedAt: null, sharedBy: null, ...overrides,
})
const openMenu = (b = book()) => {
  render(<MemoryRouter><BookActionMenu book={b} onChange={() => {}} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Options' }))
}
const openSheet = () => {
  openMenu()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Public profile' }))
}

describe('"Public profile" of a book: the reader sees what others will see, then publishes', () => {
  beforeEach(() => {
    auth.user = { id: 'vasyl', name: 'Vasyl', picture: null, isGuest: false }
    api.getProfile.mockReset().mockRejectedValue(new ApiError(404, 'none'))
    api.publish.mockReset().mockResolvedValue(undefined)
    api.unpublish.mockReset().mockResolvedValue(undefined)
  })

  it('shows the name and the book before anything is public, and publishes only on Publish', async () => {
    openSheet()

    const preview = await screen.findByRole('group', { name: 'What others see' })
    expect(preview).toHaveTextContent('Vasyl')
    expect(preview).toHaveTextContent('DuneFrank Herbert')
    expect(api.publish).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByRole('link', { name: 'See my public profile' })).toHaveAttribute('href', expect.stringContaining('/profiles/vasyl'))
    expect(api.publish).toHaveBeenCalledWith('b1')
  })

  it('takes a published book back', async () => {
    api.getProfile.mockResolvedValue({ books: [{ bookId: 'b1' }] })
    openSheet()

    fireEvent.click(await screen.findByRole('button', { name: 'Take it back' }))

    expect(await screen.findByRole('button', { name: 'Publish' })).toBeInTheDocument()
    expect(api.unpublish).toHaveBeenCalledWith('b1')
  })

  it('says that a book only on this device must be uploaded first', async () => {
    api.publish.mockRejectedValue(new ApiError(404, 'no book'))
    openSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Upload the book to the server first.')
  })

  it('says it failed, and offers no Publish, when the state is not known', async () => {
    api.getProfile.mockRejectedValue(new ApiError(500, 'down'))
    openSheet()
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not work')
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull()
  })

  it.each([
    ['a book from a friend', { sharedBy: { userId: 'anya', name: 'Anya' } }, false],
    ['a guest', {}, true],
  ])('is not offered for %s', (_, overrides, isGuest) => {
    auth.user!.isGuest = isGuest
    openMenu(book(overrides))
    expect(screen.queryByRole('menuitem', { name: 'Public profile' })).toBeNull()
  })
})
