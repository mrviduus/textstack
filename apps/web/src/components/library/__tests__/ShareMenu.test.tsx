import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const auth = vi.hoisted(() => ({ user: null as { isGuest: boolean } | null }))
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'en' }) }))
const getBookLink = vi.hoisted(() => vi.fn(async (_id: string) => '/b?k=KEY'))
const kindle = vi.hoisted(() => ({ getAddress: vi.fn(async () => 'me@kindle.com'), send: vi.fn(async (_id: string) => {}) }))
vi.mock('@textstack/shared', async (importOriginal) => {
  const real = await importOriginal<typeof import('@textstack/shared')>()
  return { ...real, bookLinkApi: { ...real.bookLinkApi, getBookLink }, kindleApi: { ...real.kindleApi, ...kindle } }
})

import { ShareMenu } from '../ShareMenu'

const own = { id: 'b1', title: 'Dune & more', author: 'Frank Herbert', fileFormat: 'epub', sharedBy: null }
const LINK = `${window.location.origin}/b?k=KEY`
const CARD = `${window.location.origin}/en/catalog/books?title=Dune+%26+more&author=Frank+Herbert`
const writeText = vi.fn()
const nav = (extra: object) => vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }, extra))
const openMenu = (book: Parameters<typeof ShareMenu>[0]['book'] = own) => {
  render(<ShareMenu book={book} />)
  fireEvent.click(screen.getByRole('button', { name: /^Share ▾|^Share$/ }))
}
const telegramLink = () => new URL(screen.getByRole('menuitem', { name: /Telegram/ }).getAttribute('href')!).searchParams.get('url')
const ready = () => waitFor(() => expect(screen.getByRole('menuitem', { name: 'Copy link' })).not.toHaveAttribute('aria-disabled'))
const items = () => screen.getAllByRole('menuitem').map((m) => m.textContent)

beforeEach(() => { auth.user = { isGuest: false }; writeText.mockReset().mockResolvedValue(undefined); kindle.send.mockClear(); getBookLink.mockReset().mockResolvedValue('/b?k=KEY'); nav({}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('ShareMenu', () => {
  it('has "Share via…" where the system can share, and Telegram where it cannot', () => {
    openMenu()
    expect(items()).toEqual(['Telegram', 'Copy link', 'Send to Kindle'])
    cleanup()
    nav({ share: vi.fn() })
    openMenu()
    expect(items()).toEqual(['Share via…', 'Copy link', 'Send to Kindle'])
  })

  it.each([
    ['a guest', { isGuest: true }, own],
    ['no session', null, own],
    ['a friend\'s book', { isGuest: false }, { ...own, sharedBy: { userId: 'o1', name: 'Ann' } }],
    ['a book only on this device', { isGuest: false }, { ...own, fileFormat: null }],
  ])('%s: no Kindle, and the link is the card of the book', (_who, user, book) => {
    auth.user = user
    openMenu(book)
    expect(items()).toEqual(['Telegram', 'Copy link'])
    expect(telegramLink()).toBe(CARD)
    expect(getBookLink).not.toHaveBeenCalled()
  })

  it('a MOBI book: Kindle is off and says why', () => {
    openMenu({ ...own, fileFormat: 'mobi' })
    const item = screen.getByRole('menuitem', { name: /Kindle takes EPUB and PDF only/ })
    expect(item).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(item)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Kindle opens the same sheet, and says when the book is sent', async () => {
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Send to Kindle' }))
    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => expect(screen.getByLabelText('Your Kindle address')).toHaveValue('me@kindle.com'))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sent to your Kindle'))
    expect(kindle.send).toHaveBeenCalledWith('b1')
  })

  it('every link of an own book is its book link', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    nav({ share })
    openMenu()
    await ready()
    expect(getBookLink).toHaveBeenCalledExactlyOnceWith('b1')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share via…' }))
    expect(share).toHaveBeenCalledWith({ title: 'Dune & more', url: LINK })
    fireEvent.click(screen.getByRole('button', { name: /^Share ▾|^Share$/ }))
    await ready()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The link is copied'))
    expect(writeText).toHaveBeenCalledWith(LINK)
    cleanup()
    vi.unstubAllGlobals()
    nav({})
    openMenu()
    await ready()
    expect(screen.getByRole('menuitem', { name: 'Telegram' }).getAttribute('href')).toMatch(/^https:\/\/t\.me\/share\/url\?/)
    expect(telegramLink()).toBe(LINK)
  })

  it('with no link from the server: the menu says so, sends nothing, and asks again when it opens again', async () => {
    getBookLink.mockRejectedValueOnce(new Error('offline'))
    openMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /No link now/ }))
    expect(screen.getByRole('menuitem', { name: 'Telegram' })).not.toHaveAttribute('href')
    expect(writeText).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: /^Share ▾|^Share$/ }))
    await ready()
    expect(telegramLink()).toBe(LINK)
  })

  it('a copy that fails says so; a share sheet that the reader closes says nothing', async () => {
    nav({ share: vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError')) })
    writeText.mockRejectedValue(new Error('denied'))
    openMenu()
    await ready()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share via…' }))
    await Promise.resolve()
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Share ▾|^Share$/ }))
    await ready()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('was not copied'))
  })

  it('a wide screen shows a menu that Escape and a click outside close; a phone shows a sheet', () => {
    openMenu()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Share ▾|^Share$/ }))
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
    cleanup()
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    openMenu()
    expect(screen.getByRole('dialog', { name: 'Share' })).toContainElement(screen.getByRole('menu'))
  })
})
