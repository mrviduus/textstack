import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getLinkedBook = vi.hoisted(() => vi.fn())
vi.mock('@textstack/shared', async (original) => {
  const real = await original<typeof import('@textstack/shared')>()
  return { ...real, bookLinkApi: { ...real.bookLinkApi, getLinkedBook } }
})
const upload = vi.hoisted(() => vi.fn())
vi.mock('../platform', () => ({ platform: { library: { uploadUserBook: upload } } }))
// A visitor with no session gets a guest session (useUploadSession): reading needs no sign-in.
vi.mock('../hooks/useUploadSession', () => ({ useUploadSession: () => (run: () => void) => run() }))
vi.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', getLocalizedPath: (p: string) => `/en${p}` }) }))

import { ApiError, initApi } from '@textstack/shared'
import { SharedBookPage } from './SharedBookPage'

const book = { title: 'Dune', author: 'Frank Herbert', description: 'A desert planet.', fileName: 'Dune.epub', byteSize: 4, hasCover: true, senderName: 'Ann Lee' as string | null, senderAvatarUrl: null }
const open = () => render(
  <MemoryRouter initialEntries={['/en/shared/#KEY']}>
    <Routes>
      <Route path="/en/shared" element={<SharedBookPage />} />
      <Route path="/en/library/my/:id" element={<p>The book page</p>} />
      <Route path="/en/library/my/:id/read" element={<p>The reading screen</p>} />
    </Routes>
  </MemoryRouter>)

describe('The page behind a book link', () => {
  initApi({ baseUrl: '/api', getAccessToken: async () => null, onUnauthorized: async () => null })
  const fetched = vi.fn()
  beforeEach(() => {
    getLinkedBook.mockReset().mockResolvedValue(book)
    upload.mockReset().mockResolvedValue({ userBookId: 'mine' })
    fetched.mockReset().mockResolvedValue(new Response('file'))
    vi.stubGlobal('fetch', fetched)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows the cover, the author and the description, and a download that needs no script', async () => {
    const { container } = open()
    expect(await screen.findByRole('heading', { name: 'Dune' })).toBeInTheDocument()
    expect(getLinkedBook).toHaveBeenCalledWith('KEY')
    expect(screen.getByText('Ann Lee shared this book with you')).toBeInTheDocument()
    expect(screen.getByText('Frank Herbert')).toBeInTheDocument()
    expect(screen.getByText('A desert planet.')).toBeInTheDocument()
    expect(container.querySelector('img')!.src).toMatch(/\/shared-book\/cover\?k=KEY$/)
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toMatch(/\/shared-book\/file\?k=KEY$/)
  })

  it('names nobody when the account of the sender has no name', async () => {
    getLinkedBook.mockResolvedValue({ ...book, senderName: null })
    open()
    await screen.findByRole('heading', { name: 'Dune' })
    expect(screen.queryByText(/shared this book with you/)).toBeNull()
  })

  it.each([['Read', 'The reading screen'], ['Add to my library', 'The book page']])('%s puts the file in the library and opens it', async (button, screenText) => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: button }))
    expect(await screen.findByText(screenText)).toBeInTheDocument()
    expect((upload.mock.calls[0][0] as File).name).toBe('Dune.epub')
  })

  it('says so when the file does not come, and the reader can try again', async () => {
    fetched.mockResolvedValueOnce(new Response('', { status: 404 }))
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Read' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The book was not added')
    expect(upload).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Read' })).toBeEnabled())
  })

  it.each([[404, /This link does not work/], [500, /The book did not load/]])('answers %i with words', async (status, text) => {
    getLinkedBook.mockRejectedValue(new ApiError(status, 'x'))
    open()
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})
