import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderHost, type HostBook } from './ReaderHost'

// #1262: the book's percent and the time left in the V2 reader's bottom bar, driven through a fake frame as
// ReaderHost.chrome.test.tsx. The pace hook is the real one: a session, the default pace (200 wpm).

vi.mock('../context/AuthContext', async (original) => ({
  ...(await original<typeof import('../context/AuthContext')>()),
  useAuth: () => ({ isAuthenticated: true }),
}))

const frame = () => screen.getByTitle('Book text') as HTMLIFrameElement
const timeLeft = () => screen.queryByTestId('v2-time-left')

// A wide screen, or a phone (`phone`). `mouse`: a pointer that hovers, which can show the bar's tooltip.
let mouse = true
let phone = false
beforeEach(() => {
  localStorage.clear()
  mouse = true
  phone = false
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 640px') ? phone : q.includes('pointer: fine') && mouse, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => { vi.unstubAllGlobals() })

function fromPage(m: object) {
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), origin: location.origin, source: frame().contentWindow })) })
}

/** A book open on screen. */
async function opened() {
  const book: HostBook = { bytes: new ArrayBuffer(8), name: 'a.epub' }
  const view = render(<MemoryRouter><ReaderHost book={book} idleHeading="idle" /></MemoryRouter>)
  vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(() => {})
  fromPage({ type: 'ready' })
  fromPage({ type: 'opened', title: 'Walden', book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
  await act(async () => {})
  return view
}

/** Halfway through a 60,000-word book, its section ending at 60 %: 6,000 words left there, 30,000 in the book. */
const relocate = (over: object = {}) => ({ type: 'relocate', fraction: 0.5, index: 1, sections: 3, toc: null, moved: true, sectionEnd: 0.6, words: 60_000, ...over })
/** A relocate, settled. */
async function relocated(over: object = {}) {
  fromPage(relocate(over))
  await act(async () => {})
}

describe('ReaderHost time left', () => {
  it('timeLeft_PaceAndWords_ChapterShown_BookInTheTooltip', async () => {
    await opened()
    await relocated()
    expect(timeLeft()).toHaveTextContent(/^30 min left in chapter$/)
    expect(timeLeft()).toHaveAttribute('title', '30 min left in chapter · 2 hr 30 min left in book')
    expect(screen.getByTestId('v2-status')).toHaveTextContent(/^50%$/)
  })

  it('timeLeft_WideTouchScreen_ChapterAndBook_NoTooltip', async () => {
    mouse = false
    await opened()
    await relocated()
    expect(timeLeft()).toHaveTextContent(/^30 min left in chapter · 2 hr 30 min left in book$/)
    expect(timeLeft()).not.toHaveAttribute('title')
  })

  it('timeLeft_Phone_ChapterOnly_NoBookTime', async () => {
    phone = true
    mouse = false
    await opened()
    await relocated()
    expect(timeLeft()).toHaveTextContent(/^30 min left in chapter$/)
    expect(timeLeft()).not.toHaveAttribute('title')
    await relocated({ sectionEnd: 'x' })
    expect(timeLeft()).toBeNull()
  })

  it('timeLeft_NoWords_Hidden', async () => {
    await opened()
    await relocated({ words: null })
    expect(timeLeft()).toBeNull()
  })

  it('timeLeft_NoSectionEnd_BookOnly', async () => {
    await opened()
    await relocated({ sectionEnd: 'x' })
    expect(timeLeft()).toHaveTextContent(/^2 hr 30 min left in book$/)
    expect(timeLeft()).not.toHaveAttribute('title')
  })

  it('timeLeft_FollowsTheLatestRelocate', async () => {
    await opened()
    await relocated()
    await relocated({ fraction: 0.9, sectionEnd: 1 })
    expect(timeLeft()).toHaveAttribute('title', '30 min left in chapter · 30 min left in book')
  })

  it('timeLeft_GoneWithThePosition_WhenAnotherBookOpens', async () => {
    const view = await opened()
    await relocated()
    expect(timeLeft()).not.toBeNull()
    view.rerender(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'b.epub' }} idleHeading="idle" /></MemoryRouter>)
    expect(timeLeft()).toBeNull()
  })

  it('percent_NoFraction_ADash', async () => {
    await opened()
    await relocated({ fraction: null })
    expect(screen.getByTestId('v2-status')).toHaveTextContent(/^—$/)
    expect(timeLeft()).toBeNull()
  })
})
