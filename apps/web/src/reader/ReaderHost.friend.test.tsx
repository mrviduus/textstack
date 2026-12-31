import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ADR-036 "Read together": the highlights of the friend who shares the book, in the reading screen. Off until the reader
// turns them on; read only; never a write of the reader's own.
const api = vi.hoisted(() => ({ getSharedMaterials: vi.fn(), listCompanions: vi.fn(async () => []) }))
vi.mock('@textstack/shared', async (original) => {
  const real = await original<typeof import('@textstack/shared')>()
  return { ...real, grantsApi: { ...real.grantsApi, ...api } }
})
const sync = vi.hoisted(() => ({ onHighlights: null as null | ((l: unknown[]) => void), writes: vi.fn() }))
vi.mock('../lib/readerSync', () => ({
  createReaderSync: (target: unknown, o: { onHighlights(l: unknown[]): void }) => {
    sync.onHighlights = o.onHighlights
    return {
      target, restore: async () => null, loadHighlights: async () => {}, store: sync.writes, setNote: sync.writes, remove: sync.writes, draft: sync.writes,
      flush: async () => {}, flushKeepalive: () => {}, close: async () => {}, note: () => null, real: (id: string) => id, deleted: () => false, resolveNote: () => {},
    }
  },
}))

import { ReaderHost, type HostBook } from './ReaderHost'

const SHA = 'a'.repeat(64)
const ID = '99999999-9999-4999-8999-999999999999'
const CFI = 'epubcfi(/6/2!/4/2,/1:0,/1:5)'
const materials = {
  highlights: [
    { id: ID, selectedText: 'by the pond', noteText: 'My favourite place', color: 'green', cfi: CFI, createdAt: '2026-12-01T00:00:00Z' },
    { id: '88888888-8888-4888-8888-888888888888', selectedText: 'no place yet', noteText: null, color: 'green', cfi: null, createdAt: '2026-12-01T00:00:00Z' },
  ],
  notes: [], flashcards: [],
}
const frameWindow = () => (screen.getByTitle('Book text') as HTMLIFrameElement).contentWindow!
let posted: { call: string; args: unknown[] }[]
const drawn = () => posted.filter((m) => m.call === 'friendHighlights').map((m) => (m.args[0] as { id: string }[]).map((h) => h.id))
const fromPage = (m: object) => act(async () => { window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), origin: location.origin, source: frameWindow() })) })

async function open(sharedBy?: string) {
  const book: HostBook = { bytes: new ArrayBuffer(8), name: 'a.epub', sync: { bookId: 'b1', fileId: 'f1', format: 'epub', sha256: SHA, size: 8, name: 'a.epub', sharedBy } }
  const view = render(<MemoryRouter><ReaderHost book={book} /></MemoryRouter>)
  vi.spyOn(frameWindow(), 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
  await fromPage({ type: 'ready' })
  await fromPage({ type: 'opened', title: 'Walden', annotatable: true, book: { sha256: SHA, size: 8, name: '1/a.epub' } })
  await act(async () => { sync.onHighlights!([]) })
  return view
}
const settings = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More options' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reading settings' }))
}
const toggle = () => screen.getByRole('switch', { name: 'Highlights and notes of Vasyl' })

beforeEach(() => {
  localStorage.clear()
  posted = []
  sync.writes.mockReset()
  api.getSharedMaterials.mockReset().mockResolvedValue(materials)
})

describe('ReaderHost: the highlights of a friend', () => {
  it('off at first; on: only those with a place are drawn, a tap shows the note, read only; off: they go', async () => {
    const view = await open('Vasyl')
    expect(drawn()).toEqual([])
    settings()
    expect(toggle()).toHaveAttribute('aria-checked', 'false')
    await act(async () => { fireEvent.click(toggle()) })
    expect(drawn().slice(-1)[0]).toEqual([ID])

    await fromPage({ type: 'highlight-tap', id: ID, x: 500, y: 100, rect: { x: 480, y: 90, w: 40, h: 20 } })
    const card = screen.getByRole('dialog', { name: 'by the pond' })
    expect(card).toHaveTextContent('My favourite place')
    expect(card).toHaveTextContent('Vasyl marked this')
    expect(card.querySelector('textarea')).toBeNull()

    await act(async () => { fireEvent.click(toggle()) })
    expect(drawn().slice(-1)[0]).toEqual([])
    expect(sync.writes).not.toHaveBeenCalled()

    // The choice is of this book on this device.
    await act(async () => { fireEvent.click(toggle()) })
    view.unmount()
    posted = []
    await open('Vasyl')
    expect(drawn().slice(-1)[0]).toEqual([ID])
  })

  it("the reader's own book: nothing is asked for", async () => {
    await open()
    settings()
    expect(api.getSharedMaterials).not.toHaveBeenCalled()
    expect(screen.queryByTestId('v2-friend-notes')).toBeNull()
  })
})
