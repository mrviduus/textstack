import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderHost, type HostBook } from './ReaderHost'
import { openedDeadlineMs } from '../../../../packages/reader/src/deadlines.mjs'

// #1263: the bars and tap zones of the V2 reader on the web, driven through a fake frame as ReaderHost.test.tsx.

const WIDTH = 1000
const frame = () => screen.getByTitle('Book text') as HTMLIFrameElement
let posted: { call: string; args: unknown[] }[]

beforeEach(() => {
  localStorage.clear()
  posted = []
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

function mount(extra: { backUrl?: string } = {}) {
  const book: HostBook = { bytes: new ArrayBuffer(8), name: 'a.epub' }
  const view = render(<MemoryRouter><ReaderHost book={book} idleHeading="idle" {...extra} /></MemoryRouter>)
  Object.defineProperty(frame(), 'clientWidth', { value: WIDTH, configurable: true })
  vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
  return view
}

function fromPage(m: object) {
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), origin: location.origin, source: frame().contentWindow })) })
}

/** A book open on screen, its bars still shown. */
function opened(reflowable = true, dir?: string) {
  const view = mount()
  fromPage({ type: 'ready' })
  fromPage({ type: 'opened', title: 'Walden', reflowable, dir, toc: [{ label: 'The Pond', href: 'c1.xhtml', depth: 0 }], book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
  posted = []
  return view
}
/** A page `tap` at `x` (page-viewport px, as the page sends it). */
const tap = (x: number) => ({ type: 'tap', x, y: 300 })
/** A page `key` (a navigation key pressed inside the book). */
const key = (k: string, shift = false, repeat = false) => ({ type: 'key', key: k, shift, repeat })
/** A page `relocate`; `moved`: the reader moved the place. */
const relocate = (fraction: number, moved: boolean) => ({ type: 'relocate', fraction, index: 0, sections: 3, toc: null, moved })

const bars = () => document.querySelector('main')!.getAttribute('data-bars')
const turns = () => posted.filter((m) => m.call === 'next' || m.call === 'prev').map((m) => m.call)
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  act(() => { fireEvent.keyDown(target, { key, ...init }) })

describe('ReaderHost bars and tap zones', () => {
  it('bars_Shown_ThenHidden3sAfterTheOpen', () => {
    opened()
    expect(bars()).toBe('shown')
    act(() => { vi.advanceTimersByTime(3000) })
    expect(bars()).toBe('hidden')
  })

  it('centreTap_TogglesTheBars_NeverTurns', () => {
    opened()
    fromPage(tap(WIDTH / 2))
    expect(bars()).toBe('hidden')
    fromPage(tap(WIDTH / 2))
    expect(bars()).toBe('shown')
    expect(turns()).toEqual([])
  })

  it('malformedTap_Dropped_NeitherTurnsNorToggles', () => {
    opened()
    for (const m of [{ type: 'tap' }, { type: 'tap', x: WIDTH - 5 }, { type: 'tap', x: '995', y: 10 }, { type: 'tap', x: 1e9, y: 10 }]) fromPage(m)
    expect(turns()).toEqual([])
    expect(bars()).toBe('shown')
  })

  it('tapOnAnEdge_Paginated_TurnsThePage_AndHidesTheBars', () => {
    opened()
    fromPage(tap(WIDTH - 5))
    fromPage(tap(5))
    expect(turns()).toEqual(['next', 'prev'])
    expect(bars()).toBe('hidden')
    fromPage(tap(WIDTH / 2))
    expect(bars()).toBe('shown')
    expect(turns()).toHaveLength(2)
  })

  it('rtlBook_LeftEdgeAndArrowLeftAreNext_AnUnknownDirIsLtr', () => {
    opened(true, 'rtl')
    fromPage(tap(5))
    fromPage(key('ArrowLeft'))
    press('ArrowRight')
    expect(turns()).toEqual(['next', 'next', 'prev'])
    cleanup()
    opened(true, 'sideways')
    fromPage(tap(5))
    expect(turns()).toEqual(['prev'])
  })

  it('relocateDir_TheLatestDirectionDecides_AMalformedOneKeepsIt', () => {
    opened(true, 'ltr')
    fromPage({ type: 'relocate', fraction: 0.1, index: 0, sections: 3, dir: 'rtl' })
    fromPage(tap(5))
    fromPage({ type: 'relocate', fraction: 0.2, index: 0, sections: 3, dir: 'up' })
    fromPage(key('ArrowLeft'))
    fromPage({ type: 'relocate', fraction: 0.3, index: 0, sections: 3, dir: 'ltr' })
    fromPage(tap(5))
    expect(turns()).toEqual(['next', 'next', 'prev'])
  })

  it('tapOnAnEdge_ScrolledFlow_Toggles', () => {
    localStorage.setItem('v2reader:flow', 'scrolled')
    opened()
    fromPage(tap(WIDTH - 5))
    expect(turns()).toEqual([])
    expect(bars()).toBe('hidden')
  })

  it('tapOnAnEdge_FixedLayoutBook_TurnsWhateverTheFlowSetting', () => {
    localStorage.setItem('v2reader:flow', 'scrolled')
    opened(false)
    fromPage(tap(WIDTH - 5))
    expect(turns()).toEqual(['next'])
  })

  it('tapOnText_OnAnEdgeToo_TogglesTheBars_TurnsNothing', () => {
    opened()
    fromPage(tap(WIDTH / 2))
    expect(bars()).toBe('hidden')
    fromPage({ ...tap(WIDTH - 5), text: true })
    expect(bars()).toBe('shown')
    fromPage({ ...tap(5), text: true })
    expect(bars()).toBe('hidden')
    expect(turns()).toEqual([])
  })

  it('pdfWordTap_AnEdgeWordTurns_ACentreWordNeitherTurnsNorToggles_AMalformedRectDropped', () => {
    // #1269 (wordPopup.mjs popupStep), a word that is not saved comes from a PDF: an edge word in paginated flow turns the page; a centre one opens its popup.
    opened()
    const word = (x: number, w = 30) => ({ type: 'word', word: 'pond', sentence: 'The pond.', cfi: 'epubcfi(/6/2)', index: 0, rect: { x, y: 10, w, h: 10 } })
    fromPage(word(WIDTH - 40))
    expect(turns()).toEqual(['next'])
    fromPage(word(WIDTH / 2 - 15))
    expect(bars()).toBe('hidden')
    expect(turns()).toEqual(['next'])
    fromPage(word(5, -3))
    expect(turns()).toEqual(['next'])
  })

  it('keyFromInsideTheBook_TurnsPages_EscShowsTheBars_AMalformedOneDropped', () => {
    opened()
    fromPage(key('ArrowRight'))
    fromPage(key('Space', true))
    fromPage(key('PageDown'))
    expect(turns()).toEqual(['next', 'prev', 'next'])
    expect(bars()).toBe('hidden')
    fromPage(key('Escape'))
    expect(bars()).toBe('shown')
    for (const m of [{ type: 'key', key: 'Enter', shift: false, repeat: false }, { type: 'key', key: 'ArrowRight', shift: false }, { type: 'key', key: ' ', shift: false, repeat: false }]) fromPage(m)
    expect(turns()).toHaveLength(3)
  })

  it('heldKey_OneTurnPerPress_InTheBookAndOnTheHost', () => {
    opened()
    fromPage(key('ArrowRight'))
    fromPage(key('ArrowRight', false, true))
    press('ArrowRight')
    press('ArrowRight', { repeat: true })
    expect(turns()).toEqual(['next', 'next'])
  })

  it('hostKeys_TurnPagesAndHideTheBars_EscShowsThem', () => {
    opened()
    press('ArrowRight')
    press('PageDown')
    press(' ')
    press('ArrowLeft')
    press('PageUp')
    press(' ', { shiftKey: true })
    expect(turns()).toEqual(['next', 'next', 'next', 'prev', 'prev', 'prev'])
    expect(bars()).toBe('hidden')
    press('Escape')
    expect(bars()).toBe('shown')
  })

  it('hostKeys_NotTheReaders_ModifiersShiftArrowSpaceOnAControlAField', () => {
    opened()
    press('ArrowLeft', { altKey: true })
    press('ArrowRight', { metaKey: true })
    press(' ', { ctrlKey: true })
    press('ArrowRight', { shiftKey: true })
    press(' ', {}, screen.getByRole('button', { name: 'Next page' }))
    const input = document.body.appendChild(document.createElement('input'))
    press('ArrowRight', {}, input)
    press(' ', {}, input)
    expect(turns()).toEqual([])
    input.remove()
  })

  it('aFocusedBarButton_ArrowsAndPageKeysStillTurn_EscShowsFromAField', () => {
    opened()
    const next = screen.getByRole('button', { name: 'Next page' })
    press('ArrowRight', {}, next)
    press('PageDown', {}, next)
    expect(turns()).toEqual(['next', 'next'])
    const input = document.body.appendChild(document.createElement('input'))
    expect(bars()).toBe('hidden')
    press('Escape', {}, input)
    expect(bars()).toBe('shown')
    input.remove()
  })

  it('barsHiding_MoveFocusOutOfThem_ToTheReader', () => {
    opened()
    // A bar's button (the page turns are at the screen's edges on a wide screen).
    const more = screen.getByRole('button', { name: 'Reading settings' })
    act(() => { more.focus() })
    press('ArrowRight', {}, more)
    expect(bars()).toBe('hidden')
    expect(document.activeElement).toBe(document.querySelector('main'))
  })

  it('relocateMoved_HidesTheBars_EitherFlow_NotMovedDoesNot', () => {
    for (const flow of ['paginated', 'scrolled']) {
      localStorage.setItem('v2reader:flow', flow)
      opened()
      fromPage(relocate(0.1, false))
      expect(bars()).toBe('shown')
      fromPage(relocate(0.2, true))
      expect(bars()).toBe('hidden')
      cleanup()
    }
  })

  it('scrollBackUp_ScrolledFlow_ShowsTheBars_AJumpBackOrPaginatedDoesNot', () => {
    // #1855: a scroll back up shows the bars, as in a web page; a scroll down hides them again.
    const scroll = (fraction: number) => ({ ...relocate(fraction, true), cause: 'turn' })
    localStorage.setItem('v2reader:flow', 'scrolled')
    opened()
    fromPage(scroll(0.3))
    expect(bars()).toBe('hidden')
    fromPage(scroll(0.25))
    expect(bars()).toBe('shown')
    fromPage(scroll(0.28))
    expect(bars()).toBe('hidden')
    // A jump to an earlier place (a search result, the contents) is not a scroll.
    fromPage({ ...relocate(0.1, true), cause: 'nav' })
    expect(bars()).toBe('hidden')
    cleanup()
    // Paginated: a page turned back hides the bars, as any turn does.
    localStorage.setItem('v2reader:flow', 'paginated')
    opened()
    fromPage(scroll(0.3))
    fromPage(scroll(0.25))
    expect(bars()).toBe('hidden')
  })

  it('aSideArrow_TurnsAsAKeyDoes_TheBarsHide', () => {
    opened()
    expect(bars()).toBe('shown')
    act(() => { screen.getByRole('button', { name: 'Next page' }).click() })
    expect(posted.map((m) => m.call)).toEqual(['next'])
    expect(bars()).toBe('hidden')
  })

  it('relocate_TheChromeReadsItThroughReadRelocate', () => {
    opened()
    fromPage({ type: 'relocate', fraction: 5, index: -1, sections: 'x', toc: 7, moved: 'yes' })
    expect(screen.getByTestId('v2-status')).toHaveTextContent(/^—$/)
    expect(bars()).toBe('shown')
  })

  it('noBookOnScreen_TapsKeysAndWordsDoNothing_ANewOpenShowsTheBarsUntilOpened', () => {
    const view = opened()
    fromPage(tap(WIDTH / 2))
    expect(bars()).toBe('hidden')
    view.rerender(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'b.epub' }} idleHeading="idle" /></MemoryRouter>)
    expect(bars()).toBe('shown')
    expect(screen.getByTestId('v2-heading')).toHaveTextContent('Opening b.epub')
    fromPage(tap(WIDTH - 5))
    fromPage(key('ArrowRight'))
    press('PageDown')
    fromPage({ type: 'word', word: 'x', sentence: 'x', cfi: null, index: 0, rect: { x: WIDTH - 40, y: 10, w: 30, h: 10 } })
    fromPage(relocate(0.4, true))
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(turns()).toEqual([])
    expect(bars()).toBe('shown')
    fromPage({ type: 'opened', title: 'B', book: { sha256: 'bb', size: 8, name: '2/b.epub' } })
    act(() => { vi.advanceTimersByTime(3000) })
    expect(bars()).toBe('hidden')
  })

  it('focusOnAHiddenBar_ShowsTheBars', () => {
    opened()
    fromPage(tap(WIDTH / 2))
    expect(bars()).toBe('hidden')
    act(() => { screen.getByRole('button', { name: 'Reading settings' }).focus() })
    expect(bars()).toBe('shown')
  })

  it('states_InLayoutAboveTheFrame_NotInABarNorOverTheBook', () => {
    const view = opened()
    view.rerender(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'b.epub' }} idleHeading="idle" /></MemoryRouter>)
    fromPage({ type: 'open-failed', name: '2/b.epub', error: 'not a zip' })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Cannot open b.epub')
    expect(alert.closest('header, footer')).toBeNull()
    expect(alert.compareDocumentPosition(frame()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(alert.closest('main')).toBe(frame().parentElement)
  })

  it('backLink_NamedAndToTheGivenUrl', () => {
    mount({ backUrl: '/en/library' })
    expect(screen.getByRole('link', { name: 'Back to the library' })).toHaveAttribute('href', '/en/library')
  })
})

describe('ReaderHost image lightbox (#1265)', () => {
  const calls = (name: string) => posted.filter((m) => m.call === name)

  it('lightboxOpen_HidesTheBars_HostKeysTurnNothing_EscapeClosesItInThePage', () => {
    opened()
    expect(bars()).toBe('shown')
    fromPage({ type: 'lightbox', open: true })
    expect(bars()).toBe('hidden')
    press('ArrowRight')
    press('PageDown')
    expect(turns()).toEqual([])
    press('Escape')
    expect(calls('closeLightbox')).toHaveLength(1)
    expect(bars()).toBe('hidden')
    fromPage({ type: 'lightbox', open: false })
    press('ArrowRight')
    expect(turns()).toEqual(['next'])
    press('Escape')
    expect(calls('closeLightbox')).toHaveLength(1)
  })

  it('lightboxOpen_ClosesAWordPopup', () => {
    opened()
    fromPage({ type: 'word', index: 0, word: 'pond', sentence: 'The pond.', cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:4)', rect: { x: 480, y: 300, w: 40, h: 20 } })
    expect(document.querySelector('.reader-card')).not.toBeNull()
    fromPage({ type: 'lightbox', open: true })
    expect(document.querySelector('.reader-card')).toBeNull()
  })

  it('lightboxOpen_ThenAnOverdueOpenRetried_AFreshFrame_EscapeIsNoLongerTheLightboxs', () => {
    const view = opened()
    fromPage({ type: 'lightbox', open: true })
    // Another book whose open never answers: its deadline, then Retry (a fresh frame, the old one's lightbox gone).
    view.rerender(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'b.epub' }} idleHeading="idle" /></MemoryRouter>)
    act(() => { vi.advanceTimersByTime(openedDeadlineMs(8)) })
    act(() => { screen.getByRole('button', { name: 'Retry' }).click() })
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    posted = []
    press('Escape')
    expect(calls('closeLightbox')).toEqual([])
  })

  it('malformedLightbox_Dropped_AFreshFrameShowsNone', () => {
    opened()
    fromPage({ type: 'lightbox', open: 'yes' })
    press('ArrowRight')
    expect(turns()).toEqual(['next'])
    fromPage({ type: 'lightbox', open: true })
    fromPage({ type: 'ready' })
    fromPage({ type: 'opened', title: 'Walden', book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
    press('ArrowRight')
    expect(turns()).toEqual(['next', 'next'])
  })

  it('phone_CardOpens_BarsHide_TheSameSelectionAgainLeavesThem_AJumpHidesThem', () => {
    // #2042: on a phone the bars go over the first line of the page.
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 640px'), addEventListener: () => {}, removeEventListener: () => {} }))
    try {
      opened()
      const selection = (y: number) => ({ type: 'selection', text: 'by the pond', sentence: 'By the pond.', cfi: 'epubcfi(/6/2)', index: 0, rect: { x: 400, y, w: 200, h: 10 } })
      fromPage(selection(100))
      expect(bars()).toBe('hidden')
      act(() => { screen.getByTestId('v2-reveal-top').click() })
      expect(bars()).toBe('shown')
      fromPage(selection(60))
      expect(bars()).toBe('shown')
      act(() => { screen.getByRole('button', { name: 'Contents' }).click() })
      act(() => { screen.getByRole('button', { name: /The Pond/ }).click() })
      expect(calls('goTo')).toHaveLength(1)
      expect(bars()).toBe('hidden')
    } finally { vi.unstubAllGlobals() }
  })
})
