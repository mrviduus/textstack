import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: { id: 'u1', isGuest: false } as { id: string; isGuest: boolean } | null, openAuthModal: vi.fn() }))
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: auth.user !== null, isLoading: false, user: auth.user, openAuthModal: auth.openAuthModal }),
}))
const api = vi.hoisted(() => ({
  catalog: { getWork: vi.fn(), listWishlist: vi.fn() },
  friends: { listReaders: vi.fn(), sendRequest: vi.fn(), getFriends: vi.fn(), setDiscoverable: vi.fn() },
  library: { getUserBooks: vi.fn() },
}))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), catalogApi: api.catalog, searchApi: api.catalog, friendsApi: api.friends }))
vi.mock('../platform', () => ({ platform: { library: api.library } }))

import { ApiError } from '@textstack/shared'
import { CatalogWorkPage } from './CatalogWorkPage'

const work = { workKey: 'OL1W', title: 'E2E V2 sync', author: 'E2E Author', coverId: null, firstPublishYear: null, description: null }
const vasyl = { userId: 'u2', name: 'Vasyl', avatarUrl: null, isFriend: false, requested: false, fraction: null }
const anya = { userId: 'u3', name: 'Anya', avatarUrl: null, isFriend: true, requested: false, fraction: null, canAsk: true }

const renderCard = () => render(
  <MemoryRouter initialEntries={['/catalog/works/OL1W']}>
    <Routes><Route path="/catalog/works/:workKey" element={<CatalogWorkPage />} /></Routes>
  </MemoryRouter>,
)

describe('Who reads this book, on the book card', () => {
  beforeEach(() => {
    auth.user = { id: 'u1', isGuest: false }
    auth.openAuthModal.mockReset()
    api.catalog.getWork.mockResolvedValue(work)
    api.catalog.listWishlist.mockResolvedValue([])
    api.library.getUserBooks.mockReset().mockResolvedValue([])
    api.friends.listReaders.mockReset().mockResolvedValue([vasyl])
    api.friends.sendRequest.mockReset().mockResolvedValue('pending')
    api.friends.getFriends.mockReset().mockResolvedValue({ discoverable: false, friends: [], incoming: [], outgoing: [] })
    api.friends.setDiscoverable.mockReset().mockResolvedValue(undefined)
  })

  it('a reader whose book has another title (a volume): the card names their book as similar (#1875)', async () => {
    api.friends.listReaders.mockResolvedValue([
      { ...vasyl, bookTitle: 'E2E V2 sync: Volume 2' },
      { ...anya, bookTitle: '  e2e v2  SYNC ' },
    ])
    renderCard()

    expect(await screen.findByText('Similar book: E2E V2 sync: Volume 2')).toBeTruthy()
    expect(screen.getAllByText(/^Similar book:/)).toHaveLength(1)
  })

  it('shows the readers of the book, and "Add friend" sends a friend request', async () => {
    renderCard()
    expect(await screen.findByRole('heading', { name: 'Who reads this book' })).toBeInTheDocument()
    expect(api.friends.listReaders).toHaveBeenCalledWith('OL1W', 'E2E V2 sync', 'E2E Author')
    const add = screen.getByRole('button', { name: 'Add Vasyl as a friend' })
    expect(add).toHaveTextContent('Add friend')
    fireEvent.click(add)
    expect(await screen.findByText('Request sent')).toBeInTheDocument()
    expect(api.friends.sendRequest).toHaveBeenCalledWith('u2', 'OL1W', 'E2E V2 sync', undefined, false)
  })

  it('shows friends first, as "Friend", with "Ask to read" and no "Add friend"', async () => {
    api.friends.listReaders.mockResolvedValue([vasyl, anya])
    renderCard()
    expect(await screen.findByText('Friend', { exact: true })).toBeInTheDocument()
    const names = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(names[0]).toContain('Anya')
    expect(names[1]).toContain('Vasyl')
    expect(screen.queryByRole('button', { name: 'Add Anya as a friend' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Ask Anya to read the book' })).toHaveTextContent('Ask to read')
  })

  it('"Ask to read" asks a friend for the book (#1801), and the card says that the request is sent', async () => {
    api.friends.listReaders.mockResolvedValue([anya])
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Ask Anya to read the book' }))
    expect(await screen.findByText('Request sent')).toBeInTheDocument()
    expect(api.friends.sendRequest).toHaveBeenCalledWith('u3', 'OL1W', 'E2E V2 sync', undefined, true)
  })

  it('a refused ask (409) says why, and the button goes', async () => {
    api.friends.listReaders.mockResolvedValue([anya])
    api.friends.sendRequest.mockRejectedValue(new ApiError(409, 'Conflict'))
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Ask Anya to read the book' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('a request between you two waits')
    expect(screen.queryByRole('button', { name: 'Ask Anya to read the book' })).toBeNull()
  })

  it('offers no "Ask to read" for a friend whose book the reader can read already', async () => {
    api.friends.listReaders.mockResolvedValue([{ ...anya, canAsk: false }])
    renderCard()
    expect(await screen.findByText('Friend', { exact: true })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask Anya to read the book' })).toBeNull()
  })

  it('shows how far a friend has read: "Anya · friend · 42%"', async () => {
    api.friends.listReaders.mockResolvedValue([{ ...anya, fraction: 0.416 }])
    renderCard()
    expect(await screen.findByText('Anya · friend · 42%')).toBeInTheDocument()
    expect(screen.queryByText('Friend', { exact: true })).toBeNull()
  })

  it('shows "Friend" when the other reader had asked first, and the Profile tab counts again', async () => {
    api.friends.sendRequest.mockResolvedValue('accepted')
    const counted = vi.fn()
    window.addEventListener('textstack:data:friends', counted)
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Add Vasyl as a friend' }))
    expect(await screen.findByText('Friend', { exact: true })).toBeInTheDocument()
    expect(counted).toHaveBeenCalledOnce()
    window.removeEventListener('textstack:data:friends', counted)
  })

  it('shows "Friend" when the API answers 409 (already friends)', async () => {
    api.friends.sendRequest.mockRejectedValue(new ApiError(409, 'Conflict'))
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Add Vasyl as a friend' }))
    expect(await screen.findByText('Friend', { exact: true })).toBeInTheDocument()
  })

  it('says that nobody shows the book yet, and the reader turns on "Show me on book cards" there', async () => {
    api.friends.listReaders.mockResolvedValue([])
    renderCard()
    expect(await screen.findByText('Nobody shows this book yet.')).toBeInTheDocument()
    const showMe = await screen.findByRole('switch', { name: 'Show me on book cards' })
    expect(showMe).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(showMe)
    await vi.waitFor(() => expect(showMe).toHaveAttribute('aria-checked', 'true'))
    expect(api.friends.setDiscoverable).toHaveBeenCalledWith(true)
  })

  it('a guest sees one line, and it opens the sign-up', async () => {
    auth.user = { id: 'g', isGuest: true }
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Create an account to see who reads this book' }))
    expect(auth.openAuthModal).toHaveBeenCalledWith('register')
    expect(api.friends.listReaders).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'Who reads this book' })).toBeNull()
  })
})

describe('the main button of the book card', () => {
  beforeEach(() => {
    auth.user = { id: 'u1', isGuest: false }
    api.catalog.getWork.mockResolvedValue(work)
    api.catalog.listWishlist.mockResolvedValue([])
    api.library.getUserBooks.mockReset().mockResolvedValue([])
    api.friends.listReaders.mockReset().mockResolvedValue([])
    api.friends.getFriends.mockReset().mockResolvedValue({ discoverable: false, friends: [], incoming: [], outgoing: [] })
  })

  it('is "Open" for a book the reader has: the same title, and no author on the reader\'s copy', async () => {
    api.library.getUserBooks.mockResolvedValue([{ id: 'b1', title: 'e2e v2 sync ', author: null, status: 'Ready' }])
    renderCard()
    expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute('href', '/en/library/my/b1/read/')
    expect(screen.queryByRole('button', { name: /Want to read/ })).toBeNull()
  })

  it('is "Want to read" for a book with the same title by another author', async () => {
    api.library.getUserBooks.mockResolvedValue([{ id: 'b1', title: 'E2E V2 sync', author: 'Somebody Else', status: 'Ready' }])
    renderCard()
    expect(await screen.findByRole('button', { name: /Want to read/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open' })).toBeNull()
  })

  it('is "Want to read" when the work has no author and the reader\'s copy has one', async () => {
    api.catalog.getWork.mockResolvedValue({ ...work, author: null })
    api.library.getUserBooks.mockResolvedValue([{ id: 'b1', title: 'E2E V2 sync', author: 'E2E Author', status: 'Ready' }])
    renderCard()
    expect(await screen.findByRole('button', { name: /Want to read/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open' })).toBeNull()
  })

  it('a book in "Want to read" offers the upload of its file', async () => {
    api.catalog.listWishlist.mockResolvedValue([{ id: 'w1', workKey: 'OL1W', title: 'E2E V2 sync', author: 'E2E Author', coverId: null }])
    const opened = vi.fn()
    window.addEventListener('textstack:open-upload', opened)
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: 'Have the file? Upload it' }))
    expect(opened).toHaveBeenCalledOnce()
    window.removeEventListener('textstack:open-upload', opened)
  })
})

describe('the Back link of the book card', () => {
  beforeEach(() => {
    auth.user = { id: 'u1', isGuest: false }
    api.catalog.getWork.mockResolvedValue(work)
    api.catalog.listWishlist.mockResolvedValue([])
    api.library.getUserBooks.mockReset().mockResolvedValue([])
    api.friends.listReaders.mockReset().mockResolvedValue([])
    api.friends.getFriends.mockReset().mockResolvedValue({ discoverable: false, friends: [], incoming: [], outgoing: [] })
  })

  const renderAt = (entries: (string | { pathname: string; key: string })[]) => render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Routes>
        <Route path="/catalog/works/:workKey" element={<CatalogWorkPage />} />
        <Route path="/catalog" element={<p>The search results</p>} />
        <Route path="/en/library" element={<p>The library</p>} />
      </Routes>
    </MemoryRouter>,
  )

  it('goes back to the page before, when this tab has one', async () => {
    window.history.replaceState({ idx: 1 }, '')
    renderAt(['/catalog?q=dune', '/catalog/works/OL1W'])
    fireEvent.click(await screen.findByRole('link', { name: /Back/ }))
    expect(await screen.findByText('The search results')).toBeInTheDocument()
  })

  it('goes to the library for a shared link, also after a redirect that gave the first entry a key', async () => {
    // React Router's index 0: the card is the first page of this tab.
    window.history.replaceState({ idx: 0, key: 'abc' }, '')
    renderAt([{ pathname: '/catalog/works/OL1W', key: 'abc' }])
    fireEvent.click(await screen.findByRole('link', { name: /Back/ }))
    expect(await screen.findByText('The library')).toBeInTheDocument()
  })
})
