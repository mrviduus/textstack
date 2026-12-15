import { ApiError, type ReadingState, type ReadingStateWrite } from '@textstack/shared'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { readerSyncApi, type SyncTarget } from '../lib/readerSync'
import { ReaderHost, type HostBook } from './ReaderHost'

// #1266 in the host, on the real session (the server faked): the end-of-book block follows the page's `atEnd`,
// "Finish book" writes the completion through the host, a failure is said with a retry, a finished book says so.

const SHA = 'a'.repeat(64)
const T: SyncTarget = { bookId: 'b1', fileId: 'f1', format: 'epub', sha256: SHA, size: 8, name: 'b1.epub' }
const cfi = (n: number) => `epubcfi(/6/${2 * n + 2}!/4/2/1:0)`
const AT = '2026-01-01T00:00:00.000Z'
const state = (revision: number, extra: Partial<ReadingState> = {}): ReadingState => ({
  bookId: T.bookId, fileId: T.fileId, currentLocator: { version: 1, scheme: 'epub-cfi', value: cfi(9), quote: 'quote 9' },
  bookFraction: 0.97, frontierLocator: null, frontierFraction: null, completedAt: null, clientRecordedAt: AT, updatedAt: AT, revision, resetRevision: null, ...extra,
})

afterEach(() => vi.restoreAllMocks())

/** The host with a synced book opened and restored; `put` is the reading-state write. */
async function reader(o: { target?: SyncTarget; server?: ReadingState | null; dev?: boolean } = {}) {
  const target = o.target ?? T
  let server = o.server === undefined ? state(4) : o.server
  vi.spyOn(readerSyncApi, 'getReadingState').mockImplementation(async () => server)
  vi.spyOn(readerSyncApi, 'annotations').mockResolvedValue([])
  const put = vi.spyOn(readerSyncApi, 'putReadingState').mockImplementation(async (_b, w: ReadingStateWrite) =>
    (server = { ...state((w.expectedRevision ?? 0) + 1), currentLocator: w.currentLocator, bookFraction: w.bookFraction, clientRecordedAt: w.clientRecordedAt, completedAt: w.completedAt ?? null }))
  const host = (book: HostBook | null) => <MemoryRouter><ReaderHost book={book} dev={o.dev} backUrl="/en/library" /></MemoryRouter>
  const view = render(host(null))
  const frame = (screen.getByTitle('Book text') as HTMLIFrameElement).contentWindow!
  vi.spyOn(frame, 'postMessage').mockImplementation((() => {}) as never)
  const fromPage = (m: object) => act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), origin: location.origin, source: frame }))
    await new Promise((r) => setTimeout(r, 0))
  })
  let opens = 0
  /** A new book handed to the host; `answer()` is the page's `opened` + `restored` for it. */
  const pick = (t: SyncTarget = target) => {
    view.rerender(host({ bytes: new ArrayBuffer(8), name: t.name, sync: o.dev ? undefined : t }))
    const name = `${++opens}/${t.name}`
    return async () => {
      await fromPage({ type: 'opened', title: 'T', format: t.format, book: { sha256: t.sha256, size: 8, name } })
      await fromPage({ type: 'restored', key: t.sha256, position: 'restored' })
    }
  }
  const openBook = (t?: SyncTarget) => pick(t)()
  await fromPage({ type: 'ready' })
  await openBook()
  const relocate = (m: object) => fromPage({ type: 'relocate', cfi: cfi(9), index: 9, sections: 10, fraction: 0.97, ...m })
  const click = (name: string) => act(async () => {
    screen.getByRole('button', { name }).click()
    await new Promise((r) => setTimeout(r, 0))
  })
  const setServer = (st: ReadingState | null) => { server = st }
  return { put, relocate, click, openBook, pick, fromPage, setServer }
}
const block = () => screen.queryByTestId('v2-finish')
const finished = () => screen.queryByTestId('v2-finished')

describe('ReaderHost finish book (#1266)', () => {
  // #1267 review: under the image lightbox the block is hidden and inert (kept mounted); a notice stays a live region,
  // only its buttons go inert, so an alert raised meanwhile is still announced.
  it('lightboxOpen_BlockHiddenAndInert_ANoticeStaysLive_ItsButtonInert', async () => {
    const { relocate, fromPage, openBook } = await reader()
    await relocate({ atEnd: true })
    const wrap = () => screen.getByTestId('v2-finish-block')
    expect(wrap().hasAttribute('inert')).toBe(false)
    await fromPage({ type: 'lightbox', open: true })
    expect(wrap().hasAttribute('inert')).toBe(true)
    expect(wrap().style.visibility).toBe('hidden')
    await fromPage({ type: 'lightbox', open: false })
    expect(wrap().hasAttribute('inert')).toBe(false)
    expect(wrap().style.visibility).toBe('')

    vi.spyOn(readerSyncApi, 'getReadingState').mockRejectedValue(new Error('offline'))
    await openBook()
    await fromPage({ type: 'lightbox', open: true })
    const alert = screen.getByTestId('v2-read-failed')
    expect(alert.closest('[inert]')).toBeNull()
    expect(alert.getAttribute('role')).toBe('alert')
    expect(alert.querySelector('button')!.hasAttribute('inert')).toBe(true)
  })

  it('relocate_AtEndThenAway_BlockShownThenHidden', async () => {
    const { relocate } = await reader()
    expect(block()).toBeNull()
    // The fraction alone never shows it (scrolled flow reports the top of the screen).
    await relocate({ fraction: 1 })
    expect(block()).toBeNull()
    await relocate({ atEnd: true })
    expect(screen.getByRole('button', { name: 'Finish book' })).toBeEnabled()
    await relocate({ atEnd: false, fraction: 0.5 })
    expect(block()).toBeNull()
  })

  it('finish_Clicked_CompletionWrittenOnTheServerWithTheRealFractionAndTheBookSaysFinished', async () => {
    const { put, relocate, click } = await reader()
    await relocate({ atEnd: true })
    await click('Finish book')
    expect(put.mock.calls.map((c) => c[1])).toEqual([expect.objectContaining({ expectedRevision: 4, bookFraction: 0.97, completedAt: expect.any(String), clientRecordedAt: AT })])
    expect(screen.getByTestId('v2-finished')).toHaveTextContent('You finished this book.')
    expect(block()).toBeNull()
  })

  it('finish_TwoClicksAtOnce_OneWrite', async () => {
    const { put, relocate } = await reader()
    await relocate({ atEnd: true })
    await act(async () => {
      const b = screen.getByRole('button', { name: 'Finish book' })
      b.click()
      b.click()
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(put).toHaveBeenCalledTimes(1)
  })

  it('finish_Offline_ErrorSaidThenRetryLands', async () => {
    const { put, relocate, click } = await reader()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    put.mockRejectedValueOnce(new ApiError(0, 'offline'))
    await relocate({ atEnd: true })
    await click('Finish book')
    expect(screen.getByRole('alert')).toHaveTextContent('Could not mark the book as finished')
    expect(screen.queryByTestId('v2-finished')).toBeNull()
    await click('Retry')
    expect(put).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('v2-finished')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('open_BookAlreadyFinished_SaysFinishedAtItsEndAndOffersNoButton', async () => {
    const { put, relocate } = await reader({ server: state(4, { completedAt: '2026-11-01T00:00:00.000Z' }) })
    expect(screen.queryByTestId('v2-finished')).toBeNull()
    await relocate({ atEnd: true })
    expect(screen.getByTestId('v2-finished')).toBeInTheDocument()
    expect(block()).toBeNull()
    expect(put).not.toHaveBeenCalled()
  })

  it('cbz_AtEnd_BlockShown', async () => {
    const { relocate } = await reader({ target: { ...T, format: 'cbz' }, server: null })
    await relocate({ atEnd: true })
    expect(block()).not.toBeNull()
  })

  it('devRoute_NoServerBook_NoBlock', async () => {
    const { relocate } = await reader({ dev: true })
    await relocate({ atEnd: true })
    expect(block()).toBeNull()
  })

  it('newOpen_ThePreviousBooksLateRelocateAndThisBooksStateNotReadYet_NoBlock', async () => {
    const { relocate, pick } = await reader()
    await relocate({ atEnd: true })
    const answer = pick({ ...T, name: 'next.epub' })
    // The old book may still relocate until the page takes up the new open: its end is not the new book's,
    // and no block offers to finish the old one meanwhile (its session is still the host's).
    await relocate({ atEnd: true })
    expect(block()).toBeNull()
    let read!: (s: ReadingState | null) => void
    vi.mocked(readerSyncApi.getReadingState).mockImplementationOnce(() => new Promise((ok) => { read = ok }))
    await answer()
    expect(block()).toBeNull()
    // This book's own end, its reading state still being read: no block from the previous book's state.
    await relocate({ atEnd: true })
    expect(block()).toBeNull()
    await act(async () => {
      read(state(1))
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(block()).not.toBeNull()
  })

  it('newOpen_AfterTheEndOfAnotherBook_BlockGoneUntilThisBooksOwnEnd', async () => {
    const { relocate, openBook } = await reader()
    await relocate({ atEnd: true })
    expect(block()).not.toBeNull()
    await openBook({ ...T, name: 'again.epub' })
    expect(block()).toBeNull()
    await relocate({ atEnd: true })
    expect(block()).not.toBeNull()
  })

  it('block_OutOfTheNoticesBox_ShowingItNeverResizesTheFrame', async () => {
    const { relocate } = await reader()
    await relocate({ atEnd: true })
    const b = screen.getByTestId('v2-finish-block')
    expect(b).toContainElement(block())
    // Not in the states box (in layout above the frame): its own fixed strip over the frame.
    expect(b.closest('.v2-reader__notices')).toBeNull()
    expect(b.parentElement).toBe(document.querySelector('main.v2-reader'))
    expect(b).toHaveClass('v2-reader__finish')
  })

  it('open_TheBooksFirstRelocateIsItsEndAndComesBeforeOpened_BlockShown', async () => {
    const { pick, fromPage } = await reader()
    const answer = pick({ ...T, name: 'short.epub' })
    // A book one screen long: its only relocate (atEnd) comes before its `opened`.
    await fromPage({ type: 'relocate', cfi: cfi(0), index: 0, sections: 1, fraction: 0, atEnd: true })
    await answer()
    expect(block()).not.toBeNull()
  })

  it('finished_ThenAResetElsewhere_ButtonBackWithoutReopening', async () => {
    const { put, relocate, click, fromPage, setServer } = await reader()
    await relocate({ atEnd: true })
    await click('Finish book')
    expect(screen.getByTestId('v2-finished')).toBeInTheDocument()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const reset = state(9, { resetRevision: 9 })
    setServer(reset)
    put.mockImplementationOnce(async () => { throw Object.assign(new ApiError(409, 'reset'), { body: { code: 'reset', message: '', current: reset } }) })
    const entry = JSON.stringify({ v: 1, book: { sha256: SHA, size: 8, name: T.name }, position: { cfi: cfi(8), quote: 'quote 8', index: 8, fraction: 0.9, at: Date.now() }, highlights: [] })
    await fromPage({ type: 'store', key: SHA, json: entry })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(screen.queryByTestId('v2-finished')).toBeNull()
    expect(screen.getByRole('button', { name: 'Finish book' })).toBeEnabled()
  })

  it('finish_NoPlaceSavedYet_SaysWhatToDo', async () => {
    const { relocate, click } = await reader({ server: null })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await relocate({ atEnd: true })
    await click('Finish book')
    expect(screen.getByRole('alert')).toHaveTextContent('Turn a page or scroll a little, then try again.')
  })
})

// #1901: the reader's own move to the end of the main text finishes the book by itself, once per open; a restore to
// the end (a book marked unread stays there) does not, and a failed automatic write says nothing.
describe('ReaderHost finishes the book by itself (#1901)', () => {
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

  it('movedToTheEnd_TheBookFinishes_ALinkBackToTheLibrary', async () => {
    const { put, relocate } = await reader()
    await relocate({ atEnd: true, moved: true, cause: 'turn' })
    await settle()
    expect(put.mock.calls.map((c) => c[1])).toEqual([expect.objectContaining({ expectedRevision: 4, completedAt: expect.any(String) })])
    expect(finished()).toHaveTextContent('You finished this book.')
    expect(screen.getByRole('link', { name: 'Back to library' })).toHaveAttribute('href', '/en/library')
  })

  it('restoredAtTheEnd_NoMove_NothingWritten_TheButtonOffered', async () => {
    const { put, relocate } = await reader()
    await relocate({ atEnd: true, moved: false })
    await settle()
    expect(put).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Finish book' })).toBeEnabled()
  })

  it('aJumpToTheEnd_AFollowedNoteOrTheContents_NothingWritten', async () => {
    const { put, relocate } = await reader()
    await relocate({ atEnd: true, moved: true, cause: 'nav' })
    await settle()
    expect(put).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Finish book' })).toBeEnabled()
  })

  it('aFinishedBookAtItsEnd_ThenResetElsewhere_NotFinishedAgainByItself', async () => {
    const { put, relocate, fromPage, setServer } = await reader({ server: state(4, { completedAt: '2026-11-01T00:00:00.000Z' }) })
    await relocate({ atEnd: true, moved: true, cause: 'turn' })
    await settle()
    expect(finished()).toBeInTheDocument()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const reset = state(9, { resetRevision: 9 })
    setServer(reset)
    put.mockImplementationOnce(async () => { throw Object.assign(new ApiError(409, 'reset'), { body: { code: 'reset', message: '', current: reset } }) })
    const entry = JSON.stringify({ v: 1, book: { sha256: SHA, size: 8, name: T.name }, position: { cfi: cfi(8), quote: 'quote 8', index: 8, fraction: 0.9, at: Date.now() }, highlights: [] })
    await fromPage({ type: 'store', key: SHA, json: entry })
    await settle()
    expect(screen.getByRole('button', { name: 'Finish book' })).toBeEnabled()
    expect(put.mock.calls.filter((c) => c[1].completedAt)).toHaveLength(0)
  })

  it('theEndKnownOnlyLater_AfterTheReadersMove_TheBookFinishes', async () => {
    const { put, relocate, fromPage } = await reader()
    await relocate({ atEnd: false, moved: true, cause: 'turn' })
    await fromPage({ type: 'at-end', atEnd: 'yes' })
    expect(block()).toBeNull()
    await fromPage({ type: 'at-end', atEnd: true })
    await settle()
    expect(finished()).toBeInTheDocument()
    expect(put).toHaveBeenCalledTimes(1)
  })

  it('theMovesPlaceNotSavedYet_TriesAgain_TheBookFinishesOnceItIs', async () => {
    const { put, relocate, setServer } = await reader({ server: null })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await relocate({ atEnd: true, moved: true, cause: 'turn' })
    await settle()
    expect(finished()).toBeNull()
    // The page's save of the move lands on the server meanwhile.
    setServer(state(4))
    await act(async () => { await new Promise((r) => setTimeout(r, 1100)) })
    expect(finished()).toBeInTheDocument()
    expect(put.mock.calls.filter((c) => c[1].completedAt)).toHaveLength(1)
  })

  it('theAutomaticWriteFails_NothingSaid_TheButtonOffered_NoSecondTryOnTheNextVisit', async () => {
    const { put, relocate } = await reader()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    put.mockRejectedValueOnce(new ApiError(0, 'offline'))
    await relocate({ atEnd: true, moved: true, cause: 'turn' })
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Finish book' })).toBeEnabled()
    // Away and back: the block mounts again, the automatic finish does not run again in this open.
    await relocate({ atEnd: false, moved: true, cause: 'turn', fraction: 0.5 })
    await relocate({ atEnd: true, moved: true, cause: 'turn' })
    await settle()
    expect(put).toHaveBeenCalledTimes(1)
  })
})

