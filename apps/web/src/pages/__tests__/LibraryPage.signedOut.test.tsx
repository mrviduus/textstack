import { useEffect } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  withoutSession: false,
  getUserBooks: vi.fn(),
  firstBookMounts: 0,
  auth: { isAuthenticated: false, isLoading: false, user: null as { id: string } | null, openAuthModal: vi.fn() },
}))
vi.mock('../../platform', () => ({
  platform: { library: { get withoutSession() { return state.withoutSession }, getUserBooks: () => state.getUserBooks() } },
}))
vi.mock('../../context/AuthContext', () => ({ useAuth: () => state.auth }))
vi.mock('../../components/SeoHead', () => ({ SeoHead: () => null }))
vi.mock('../../components/library/LibrarySidebar', () => ({ LibrarySidebar: () => null }))
vi.mock('../../components/library/UploadDropZone', () => ({
  UploadDropZone: () => {
    useEffect(() => { state.firstBookMounts++ }, [])
    return <p>add your first book</p>
  },
}))
vi.mock('../../components/library/UploadBookListItem', () => ({
  UploadBookListItem: ({ book }: { book: { title: string } }) => <p>{book.title}</p>,
}))

import { OPEN_UPLOAD_EVENT } from '../../lib/openUpload'
import { LibraryPage } from '../LibraryPage'

const book = { id: 'b1', title: 'A Book On The Device', author: null, tags: [], status: 'Ready', createdAt: '2026-11-01T00:00:00Z' }
const open = () => render(<MemoryRouter initialEntries={['/en/library']}><LibraryPage /></MemoryRouter>)

describe('the library with no session', () => {
  beforeEach(() => {
    state.withoutSession = false
    state.getUserBooks.mockReset().mockResolvedValue([book])
    state.auth.openAuthModal.mockReset()
    state.auth.isAuthenticated = false
    state.auth.user = null
    state.firstBookMounts = 0
  })

  it('offers a website visitor to upload a book or to sign in, and reads no books', () => {
    const uploads = vi.fn()
    window.addEventListener(OPEN_UPLOAD_EVENT, uploads)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Upload a book' }))
    window.removeEventListener(OPEN_UPLOAD_EVENT, uploads)
    expect(uploads).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(state.auth.openAuthModal).toHaveBeenCalledTimes(1)
    expect(state.getUserBooks).not.toHaveBeenCalled()
  })

  it('lists the books on the device in the Android app, and offers to sign in to keep them', async () => {
    state.withoutSession = true
    open()
    expect(await screen.findByText('A Book On The Device')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('these books are on this device')
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(state.auth.openAuthModal).toHaveBeenCalledTimes(1)
  })

  it('offers a first book, with no sign-in banner, when the device has none', async () => {
    state.withoutSession = true
    state.getUserBooks.mockResolvedValue([])
    open()
    expect(await screen.findByText('add your first book')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
  })

  // The first pick of a new reader makes the guest session, and the library loads again. The panel holds the
  // picked file: a second mount loses it, and the reader must pick the file again.
  it('keeps the first-book panel while the library loads again for the new guest session', async () => {
    state.withoutSession = true
    state.getUserBooks.mockResolvedValue([])
    const view = open()
    await screen.findByText('add your first book')

    state.getUserBooks.mockReturnValue(new Promise(() => {}))
    state.auth.isAuthenticated = true
    state.auth.user = { id: 'guest-1' }
    view.rerender(<MemoryRouter initialEntries={['/en/library']}><LibraryPage /></MemoryRouter>)

    await waitFor(() => expect(state.getUserBooks).toHaveBeenCalledTimes(2))
    expect(state.firstBookMounts).toBe(1)
  })
})
