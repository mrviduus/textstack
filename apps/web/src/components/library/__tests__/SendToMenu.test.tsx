import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const auth = vi.hoisted(() => ({ user: null as { isGuest: boolean } | null }))
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'en' }) }))
const kindle = vi.hoisted(() => ({ getAddress: vi.fn(async () => 'me@kindle.com'), send: vi.fn(async (_id: string) => {}) }))
vi.mock('@textstack/shared', async (importOriginal) => {
  const real = await importOriginal<typeof import('@textstack/shared')>()
  return { ...real, kindleApi: { ...real.kindleApi, ...kindle } }
})

import { SendToMenu } from '../SendToMenu'

const own = { id: 'b1', title: 'Dune & more', author: 'Frank Herbert', fileFormat: 'epub', sharedBy: null }
const LINK = `${window.location.origin}/en/catalog/books?title=Dune+%26+more&author=Frank+Herbert`
const writeText = vi.fn()
const nav = (extra: object) => vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }, extra))
const openMenu = (book: Parameters<typeof SendToMenu>[0]['book'] = own) => {
  render(<SendToMenu book={book} />)
  fireEvent.click(screen.getByRole('button', { name: /Send to/ }))
}
const items = () => screen.getAllByRole('menuitem').map((m) => m.textContent)

beforeEach(() => { auth.user = { isGuest: false }; writeText.mockReset().mockResolvedValue(undefined); kindle.send.mockClear(); nav({}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('SendToMenu', () => {
  it('has "Share via…" only where the system can share', () => {
    openMenu()
    expect(items()).toEqual(['Kindle', 'Telegram', 'Copy link'])
    cleanup()
    nav({ share: vi.fn() })
    openMenu()
    expect(items()).toEqual(['Kindle', 'Telegram', 'Share via…', 'Copy link'])
  })

  it.each([
    ['a guest', { isGuest: true }, own],
    ['no session', null, own],
    ['a friend\'s book', { isGuest: false }, { ...own, sharedBy: { userId: 'o1', name: 'Ann' } }],
    ['a book only on this device', { isGuest: false }, { ...own, fileFormat: null }],
  ])('%s: no Kindle, and the link still goes', (_who, user, book) => {
    auth.user = user
    openMenu(book)
    expect(items()).toEqual(['Telegram', 'Copy link'])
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
    fireEvent.click(screen.getByRole('menuitem', { name: 'Kindle' }))
    expect(screen.queryByRole('menu')).toBeNull()
    await waitFor(() => expect(screen.getByLabelText('Your Kindle address')).toHaveValue('me@kindle.com'))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sent to your Kindle'))
    expect(kindle.send).toHaveBeenCalledWith('b1')
  })

  it('every link is the card of the book: its title and author, never the book in the library', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    nav({ share })
    openMenu()
    const telegram = new URL(screen.getByRole('menuitem', { name: 'Telegram' }).getAttribute('href')!)
    expect([telegram.origin + telegram.pathname, telegram.searchParams.get('url')]).toEqual(['https://t.me/share/url', LINK])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share via…' }))
    expect(share).toHaveBeenCalledWith({ title: 'Dune & more', url: LINK })
    fireEvent.click(screen.getByRole('button', { name: /Send to/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The link is copied'))
    expect(writeText).toHaveBeenCalledWith(LINK)
    expect(LINK).not.toContain('b1')
  })

  it('a copy that fails says so; a share sheet that the reader closes says nothing', async () => {
    nav({ share: vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError')) })
    writeText.mockRejectedValue(new Error('denied'))
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share via…' }))
    await Promise.resolve()
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Send to/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('was not copied'))
  })

  it('a wide screen shows a menu that Escape and a click outside close; a phone shows a sheet', () => {
    openMenu()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Send to/ }))
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
    cleanup()
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    openMenu()
    expect(screen.getByRole('dialog', { name: 'Send to' })).toContainElement(screen.getByRole('menu'))
  })
})
