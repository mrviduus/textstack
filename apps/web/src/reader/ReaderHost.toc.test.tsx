import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderHost, type HostBook } from './ReaderHost'

// #1261: the table of contents of the V2 reader on the web, through a fake frame as
// ReaderHost.chrome.test.tsx.

const frame = () => screen.getByTitle('Book text') as HTMLIFrameElement
let posted: { call: string; args: unknown[] }[]

beforeEach(() => {
  localStorage.clear()
  posted = []
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

const host = (book: HostBook) => <MemoryRouter><ReaderHost book={book} idleHeading="idle" /></MemoryRouter>

function fromPage(m: object) {
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), origin: location.origin, source: frame().contentWindow })) })
}

const TOC = [
  { label: 'Part One', href: 'p1.xhtml', depth: 0 },
  { label: 'The Pond', href: 'c1.xhtml', depth: 1 },
  { label: 'The Woods', href: 'c2.xhtml#woods', depth: 1 },
  { label: 'Part Two', href: 'p2.xhtml', depth: 0 },
]

/** A book open on screen with `toc`, the reader at `tocIndex` (none: no relocate yet). */
function opened(toc: unknown, tocIndex?: number | null) {
  const view = render(host({ bytes: new ArrayBuffer(8), name: 'a.epub' }))
  vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
  fromPage({ type: 'ready' })
  fromPage({ type: 'opened', title: 'Walden', toc, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
  if (tocIndex !== undefined) fromPage(relocate(tocIndex))
  posted = []
  return view
}
const relocate = (tocIndex: unknown, moved = false) => ({ type: 'relocate', fraction: 0.4, index: 1, sections: 4, toc: 'x', tocIndex, moved })
const contents = () => screen.queryByRole('button', { name: 'Contents' })
/** As a real click does: the button takes focus, then opens the dialog. */
const openDrawer = () => act(() => {
  contents()!.focus()
  fireEvent.click(contents()!)
})
const dialog = () => screen.queryByRole('dialog', { name: 'Contents' })
const entries = () => within(dialog()!).getAllByRole('button').filter((b) => b.hasAttribute('data-depth'))
const current = () => entries().filter((b) => b.getAttribute('aria-current') === 'true').map((b) => b.textContent)
const goTos = () => posted.filter((m) => m.call === 'goTo').map((m) => m.args.slice(0, 2))
const bars = () => document.querySelector('main')!.getAttribute('data-bars')

describe('ReaderHost table of contents', () => {
  it('contents_BookWithAToc_OpensADialogOfNestedEntriesWithTheCurrentOneMarkedAndFocused', () => {
    opened(TOC, 2)
    expect(dialog()).toBeNull()
    openDrawer()
    expect(dialog()!.getAttribute('aria-modal')).toBe('true')
    expect(entries().map((b) => [b.textContent, b.getAttribute('data-depth')])).toEqual([['Part One', '0'], ['The Pond', '1'], ['The Woods', '1'], ['Part Two', '0']])
    expect(entries()[1].style.paddingLeft).not.toBe(entries()[0].style.paddingLeft)
    expect(current()).toEqual(['The Woods'])
    expect(document.activeElement).toBe(entries()[2])
  })

  it('contents_NoRelocateYet_NothingMarkedAndFocusOnClose', () => {
    opened(TOC)
    openDrawer()
    expect(current()).toEqual([])
    expect(document.activeElement).toBe(within(dialog()!).getByRole('button', { name: 'Close contents' }))
  })

  it('ctrlF_InThePanelOnContents_SwitchesToSearch', () => {
    // #1936: the panel keeps its keys from the window: Ctrl/Cmd+F in it is handled there.
    const view = render(host({ bytes: new ArrayBuffer(8), name: 'a.epub' }))
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    fromPage({ type: 'opened', title: 'Walden', toc: TOC, searchable: true, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
    fromPage(relocate(1))
    openDrawer()
    const tab = (name: string) => within(dialog()!).getByRole('tab', { name })
    expect(tab('Contents').getAttribute('aria-selected')).toBe('true')
    act(() => { fireEvent.keyDown(tab('Contents'), { key: 'f', metaKey: true }) })
    expect(tab('Search').getAttribute('aria-selected')).toBe('true')
    view.unmount()
  })

  it('entry_Chosen_GoesToItsHrefAsTheReadersChoice_ClosesAndGivesFocusBack', () => {
    opened(TOC, 0)
    openDrawer()
    act(() => { fireEvent.click(entries()[2]) })
    expect(goTos()).toEqual([['c2.xhtml#woods', true]])
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(contents())
  })

  it('entry_Chosen_ItsRelocateKeepsTheBars', () => {
    opened(TOC, 0)
    openDrawer()
    act(() => { fireEvent.click(entries()[3]) })
    fromPage(relocate(3, true))
    expect(bars()).toBe('shown')
  })

  it.each([
    ['no toc', undefined],
    ['an empty toc', []],
    ['a toc of malformed entries', [null, { label: 'x' }, { href: 'x.xhtml' }, 'c1.xhtml']],
    ['a toc that is no list', 'c1.xhtml'],
  ])('contents_%s_NoButton', (_name, toc) => {
    opened(toc, 0)
    expect(contents()).toBeNull()
    // The page turns stay.
    expect(screen.getByRole('button', { name: 'Next page' })).toBeTruthy()
  })

  it('current_RepeatedLabelsAndADroppedEntry_MarkedByThePagesIndex', () => {
    opened([{ label: 'Notes', href: 'a.xhtml', depth: 0 }, { label: '', href: 'gone.xhtml', depth: 0 }, { label: 'Notes', href: 'b.xhtml', depth: 0 }, { label: 'Notes', href: 'c.xhtml', depth: 0 }], 2)
    openDrawer()
    expect(entries().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true', null])
    act(() => { fireEvent.click(entries()[1]) })
    expect(goTos()).toEqual([['b.xhtml', true]])
  })

  it.each([[99], [-1], ['2'], [1.5], [null]])('current_TocIndex%s_NothingMarked', (tocIndex) => {
    opened(TOC, tocIndex as never)
    openDrawer()
    expect(current()).toEqual([])
  })

  it('current_FollowsTheLatestRelocate', () => {
    opened(TOC, 0)
    fromPage(relocate(3))
    openDrawer()
    expect(current()).toEqual(['Part Two'])
  })

  it('dialog_Escape_Closes_AndItsKeysNeverTurnThePage', () => {
    opened(TOC, 1)
    openDrawer()
    for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', ' ']) act(() => { fireEvent.keyDown(document.activeElement!, { key }) })
    expect(posted.filter((m) => m.call !== 'describe')).toEqual([])
    act(() => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(contents())
  })

  it('dialog_TabOnTheLastEntry_WrapsToTheCloseButton', () => {
    opened(TOC, 3)
    openDrawer()
    expect(document.activeElement).toBe(entries()[3])
    act(() => { fireEvent.keyDown(document.activeElement!, { key: 'Tab' }) })
    expect(document.activeElement).toBe(within(dialog()!).getByRole('button', { name: 'Close contents' }))
  })

  it('dialog_BackdropOrClose_Closes', () => {
    opened(TOC, 1)
    openDrawer()
    act(() => { fireEvent.click(document.querySelector('.reader-drawer-backdrop')!) })
    expect(dialog()).toBeNull()
    openDrawer()
    act(() => { fireEvent.click(within(dialog()!).getByRole('button', { name: 'Close contents' })) })
    expect(dialog()).toBeNull()
    expect(goTos()).toEqual([])
  })

  it('newOpen_TheContentsOfTheBookBeforeGo', () => {
    const view = opened(TOC, 1)
    openDrawer()
    view.rerender(host({ bytes: new ArrayBuffer(8), name: 'b.epub' }))
    // Opening: no book on screen, so no contents of the one before.
    expect(dialog()).toBeNull()
    expect(contents()).toBeNull()
    fromPage({ type: 'opened', title: 'Other', toc: [{ label: 'Only', href: 'o.xhtml', depth: 0 }], book: { sha256: 'bb', size: 8, name: '2/b.epub' } })
    expect(dialog()).toBeNull()
    // The place of the book before is not this one's: no entry is current until its own relocate.
    openDrawer()
    expect(entries().map((b) => b.textContent)).toEqual(['Only'])
    expect(current()).toEqual([])
  })
})

describe('ReaderHost place in the contents', () => {
  const status = () => screen.getByTestId('v2-status').textContent
  const A = { type: 'opened', title: 'Walden', toc: TOC, book: { sha256: 'aa', size: 8, name: '1/a.epub' } }

  /** As the page does it: a book's first relocate comes before its `opened`, and a fixed-layout book sends no other. */
  function openedAfterItsRelocate(tocIndex: number) {
    const view = render(host({ bytes: new ArrayBuffer(8), name: 'a.epub' }))
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    fromPage(relocate(tocIndex))
    fromPage(A)
    posted = []
    return view
  }

  it('current_TheRelocateBeforeOpened_IsThisBooksPlace', () => {
    openedAfterItsRelocate(2)
    openDrawer()
    expect(current()).toEqual(['The Woods'])
  })

  it('current_ABookKeptAfterAFailedOpen_ItsOwnListAndPlace', () => {
    const view = render(host({ bytes: new ArrayBuffer(8), name: 'a.epub' }))
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    // A newer open starts before the first book answered; the page still shows the first one, which then answers.
    view.rerender(host({ bytes: new ArrayBuffer(8), name: 'b.epub' }))
    fromPage(relocate(2))
    fromPage(A)
    expect(contents()).toBeNull()
    fromPage({ type: 'open-failed', name: '2/b.epub', error: 'not a book' })
    // The failed open cleared the position: no title without its percent.
    expect(status()).toBe('')
    openDrawer()
    expect(entries().map((b) => b.textContent)).toEqual(['Part One', 'The Pond', 'The Woods', 'Part Two'])
    expect(current()).toEqual(['The Woods'])
  })

  it('chosenEntry_NoRelocateFollows_IsTheCurrentOneAtOnce_UntilARelocateSaysOtherwise', () => {
    opened(TOC, 0)
    // A jump within the view on screen may send no relocate.
    openDrawer()
    act(() => { fireEvent.click(entries()[1]) })
    expect(status()).toBe('40% · The Pond')
    // The dialog.
    openDrawer()
    expect(current()).toEqual(['The Pond'])
    act(() => { fireEvent.click(entries()[3]) })
    openDrawer()
    expect(current()).toEqual(['Part Two'])
    act(() => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(goTos()).toEqual([['c1.xhtml', true], ['p2.xhtml', true]])
    fromPage(relocate(2))
    expect(status()).toBe('40% · The Woods')
  })

  it('status_ThePercentAndTheCurrentEntrysTitle_NeverASectionNumber', () => {
    opened(TOC, 2)
    // The resolved entry's label, not the relocate's raw one ('x'); no "section 2/4".
    expect(status()).toBe('40% · The Woods')
    fromPage({ ...relocate(3), fraction: 0.416, index: 3 })
    expect(status()).toBe('42% · Part Two')
  })

  it.each([['no entry yet', TOC, null], ['an index past the list', TOC, 99], ['a book with no contents', [], 1]])('status_%s_ThePercentAlone', (_name, toc, tocIndex) => {
    opened(toc, tocIndex)
    expect(status()).toBe('40%')
  })

  it('status_BeforeAnyRelocate_Empty', () => {
    opened(TOC)
    expect(status()).toBe('')
  })
})

describe('ReaderHost contents asked for on open (#1557)', () => {
  /** `openContents` (the route's `?contents=1`), the book opened as `format` with `toc` in its `opened`. */
  function openedAsked(format: string, toc: unknown[], shown = vi.fn()) {
    render(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'a.pdf' }} idleHeading="idle" openContents onContentsShown={shown} /></MemoryRouter>)
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    fromPage({ type: 'opened', format, title: 'Scan', toc, book: { sha256: 'aa', size: 8, name: '1/a.pdf' } })
    return shown
  }

  it('aPdf_ItsOutlineComesAfterOpened_TheContentsOpenWhenItDoes', () => {
    const shown = openedAsked('pdf', [])
    expect(dialog()).toBeNull()
    fromPage({ type: 'toc', key: 'aa', toc: TOC, tocIndex: 0 })
    expect(entries().map((b) => b.textContent)).toEqual(['Part One', 'The Pond', 'The Woods', 'Part Two'])
    expect(shown).toHaveBeenCalledTimes(1)
  })

  it('aPdfWithNoOutline_NothingOpens_AndALaterOneDoesNot', () => {
    const shown = openedAsked('pdf', [])
    fromPage({ type: 'toc', key: 'aa', toc: [], tocIndex: null })
    fromPage({ type: 'toc', key: 'aa', toc: TOC, tocIndex: 0 })
    expect(dialog()).toBeNull()
    expect(shown).not.toHaveBeenCalled()
  })

  it('anEpubWithNoContents_TheRequestEndsAtOpened', () => {
    const shown = openedAsked('epub', [])
    fromPage({ type: 'toc', key: 'aa', toc: TOC, tocIndex: 0 })
    expect(dialog()).toBeNull()
    expect(shown).not.toHaveBeenCalled()
  })
})

describe('ReaderHost messages right after opened (#1204, #1557; the Android race)', () => {
  it('tocAndBookStopped_TheMomentAfterOpened_AreTakenForThatBook', () => {
    opened([])
    fromPage({ type: 'toc', key: 'aa', toc: TOC, tocIndex: 1 })
    fromPage({ type: 'book-stopped', key: 'aa', error: 'this page could not be drawn: Array buffer allocation failed' })
    openDrawer()
    expect(current()).toEqual(['The Pond'])
    expect(screen.getByTestId('v2-stopped')).toBeTruthy()
  })

  it('bookStopped_ForAnotherBook_Dropped', () => {
    opened([])
    fromPage({ type: 'book-stopped', key: 'bb', error: 'x' })
    expect(screen.queryByTestId('v2-stopped')).toBeNull()
  })

  it('contents_ChaptersReadAndHighlighted_EachTopLevelEntryShowsItsMarks', async () => {
    render(host({ bytes: new ArrayBuffer(8), name: 'a.epub' }))
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    fromPage({ type: 'opened', title: 'Walden', toc: TOC, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
    fromPage({ ...relocate(3), fraction: 0.7 })
    // A highlight in The Woods' file: under The Woods, a chapter of Part One.
    fromPage({ type: 'highlight-list', key: 'aa', highlights: [{ id: 'h1', cfi: 'epubcfi(/6/6!/4/2,/1:0,/1:5)', text: 'quiet', color: 'green' }] })
    // The page is asked where the chapters start only when the panel opens.
    expect(posted.filter((m) => m.call === 'describe')).toEqual([])
    openDrawer()
    const id = posted.find((m) => m.call === 'describe')!.args[0]
    // The page's contents for the server: where each entry starts, in which spine file.
    const starts = [[0, 0], [0.1, 1], [0.3, 2], [0.6, 3]].map(([fraction, section], i) => ({ key: `toc-${i}`, title: TOC[i].label, depth: TOC[i].depth, fraction, section }))
    await act(async () => { fromPage({ type: 'described', id, meta: { title: 'Walden', author: '', lang: 'en', description: '' }, cover: null, toc: starts }) })
    // #1926: Part One is a part (by its title): the marks are its chapters'.
    expect(entries().map((b) => b.textContent)).toEqual(['Part One', 'The Pond', 'The Woods1 highlight', 'Part Two'])
    expect(entries().map((b) => b.getAttribute('aria-label'))).toEqual([null, 'The Pond, Read', 'The Woods, 1 highlight, Read', 'Part Two'])
  })

  it('reached_TheRestoreCountsAJumpFromContentsDoesNot', async () => {
    opened(TOC, 0)
    // The restore's landing: Part One read.
    fromPage({ ...relocate(3), fraction: 0.65, cause: 'nav' })
    openDrawer()
    act(() => { fireEvent.click(entries()[0]) })
    fromPage({ ...relocate(0), fraction: 0.05, cause: 'nav' })
    // The reader jumps from Contents back, then to near the end: nothing on the way is read.
    openDrawer()
    act(() => { fireEvent.click(entries()[3]) })
    fromPage({ ...relocate(3), fraction: 0.95, cause: 'nav' })
    openDrawer()
    const id = posted.find((m) => m.call === 'describe')!.args[0]
    const starts = [[0, 0], [0.1, 1], [0.3, 2], [0.6, 3]].map(([fraction, section], i) => ({ key: `toc-${i}`, title: TOC[i].label, depth: TOC[i].depth, fraction, section }))
    await act(async () => { fromPage({ type: 'described', id, meta: { title: 'Walden', author: '', lang: 'en', description: '' }, cover: null, toc: starts }) })
    expect(entries().map((b) => b.getAttribute('aria-label'))).toEqual([null, 'The Pond, Read', 'The Woods, Read', 'Part Two'])
  })
})

// #1919: back on a wide screen's bottom bar, beside the big side arrows (#1912).
describe('ReaderHost section controls', () => {
  const prev = () => screen.queryByTestId('v2-prev-section')
  const next = () => screen.queryByTestId('v2-next-section')

  it('sections_OnThePhone_None_TheBottomBarStaysSmall', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 640px'), addEventListener: () => {}, removeEventListener: () => {} }))
    try {
      opened(TOC, 1)
      expect(prev()).toBeNull()
      expect(next()).toBeNull()
    } finally { vi.unstubAllGlobals() }
  })

  // #1930: « and » icons, always on the bar; the chapter's title in the name and the tooltip, disabled at an end.
  const name = (b: HTMLElement | null) => (b as HTMLButtonElement).disabled ? 'disabled' : b!.getAttribute('aria-label')

  it('sections_InTheMiddle_NamedByTitleNeverByNumber_AndGoThereAsTheReadersChoice', () => {
    opened(TOC, 1)
    expect(name(prev())).toBe('Previous chapter: Part One')
    expect(name(next())).toBe('Next chapter: The Woods')
    expect(next()!.getAttribute('title')).toBe('The Woods')
    act(() => { fireEvent.click(next()!) })
    // The chosen entry is the place at once: the one before it is now The Pond.
    act(() => { fireEvent.click(prev()!) })
    expect(goTos()).toEqual([['c2.xhtml#woods', true], ['c1.xhtml', true]])
  })

  it('sections_AtTheEnds_OnlyTheOneThatExists', () => {
    opened(TOC, 0)
    expect(name(prev())).toBe('disabled')
    expect(name(next())).toBe('Next chapter: The Pond')
    fromPage(relocate(3))
    expect(name(prev())).toBe('Previous chapter: The Woods')
    expect(name(next())).toBe('disabled')
  })

  it('sections_BeforeTheFirstEntry_TheFirstIsNext', () => {
    opened(TOC, null)
    expect(name(prev())).toBe('disabled')
    expect(name(next())).toBe('Next chapter: Part One')
  })

  it('sections_AMove_KeepsTheBars', () => {
    opened(TOC, 1)
    act(() => { fireEvent.click(next()!) })
    fromPage(relocate(2, true))
    expect(bars()).toBe('shown')
    expect(name(next())).toBe('Next chapter: Part Two')
  })
})

// #1923: a chapter on the book page opens the reader there (`?chapter=toc-<n>`), after the saved place is restored.
describe('ReaderHost chapter link', () => {
  it('chapter_TocEntryAsked_GoesThereOnceThePlaceIsRestored_ThenSaysSo', () => {
    const shown = vi.fn()
    render(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'a.epub' }} idleHeading="idle" chapter="toc-2" onChapterShown={shown} /></MemoryRouter>)
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    fromPage({ type: 'opened', title: 'Walden', toc: TOC, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
    // Not before the restore: it would undo the jump.
    expect(goTos()).toEqual([])
    fromPage({ type: 'restored', key: 'aa', position: 'restored' })
    expect(goTos()).toEqual([['c2.xhtml#woods', true]])
    expect(shown).toHaveBeenCalledTimes(1)
  })

  it('chapter_NoSuchEntryInTheContents_DroppedAndNoJump', () => {
    const shown = vi.fn()
    render(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'a.epub' }} idleHeading="idle" chapter="toc-12" onChapterShown={shown} /></MemoryRouter>)
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    fromPage({ type: 'opened', title: 'Walden', toc: TOC, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
    fromPage({ type: 'restored', key: 'aa', position: 'restored' })
    expect(goTos()).toEqual([])
    expect(shown).toHaveBeenCalledTimes(1)
  })

  it('chapter_NotAnEntryKey_DroppedAndNoJump', () => {
    const shown = vi.fn()
    render(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'a.epub' }} idleHeading="idle" chapter="section-3" onChapterShown={shown} /></MemoryRouter>)
    vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
    fromPage({ type: 'ready' })
    fromPage({ type: 'opened', title: 'Walden', toc: TOC, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
    fromPage({ type: 'restored', key: 'aa', position: 'restored' })
    expect(goTos()).toEqual([])
    expect(shown).toHaveBeenCalledTimes(1)
  })
})
