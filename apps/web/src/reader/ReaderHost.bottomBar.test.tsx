import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderHost } from './ReaderHost'

// #1930: the wide bottom bar: the pages, a page typed, the slider, Back and Forward over jumps, the "Go back" notice.

const frame = () => screen.getByTitle('Book text') as HTMLIFrameElement
let posted: { call: string; args: unknown[] }[]

beforeEach(() => {
  localStorage.clear()
  posted = []
})

function fromPage(m: object) {
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), origin: location.origin, source: frame().contentWindow })) })
}
const TOC = [{ label: 'The Pond', href: 'c1.xhtml', depth: 0 }, { label: 'The Woods', href: 'c2.xhtml', depth: 0 }]
const at = (page: number, tocIndex = 0, cause = 'turn') => ({ type: 'relocate', fraction: page / 300, index: tocIndex + 1, sections: 3, toc: TOC[tocIndex].label, tocIndex, cfi: `epubcfi(/6/${2 * page}!/4/2)`, moved: cause === 'turn', cause, page, pages: 300 })
function opened() {
  render(<MemoryRouter><ReaderHost book={{ bytes: new ArrayBuffer(8), name: 'a.epub' }} idleHeading="idle" /></MemoryRouter>)
  vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
  fromPage({ type: 'ready' })
  fromPage({ type: 'opened', title: 'Walden', toc: TOC, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
  fromPage(at(41))
  posted = []
}
const goTos = () => posted.filter((m) => m.call === 'goTo').map((m) => m.args.slice(0, 2))
/** #1933: the page says the host's last jump landed (`ok`) or not. */
const landed = (ok = true) => {
  const id = posted.filter((m) => m.call === 'goTo').slice(-1)[0].args[2]
  fromPage({ type: 'goto-landed', id, ok })
}
const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement

describe('ReaderHost bottom bar', () => {
  it('pages_ShownAsPageOfPages_WithTheChapter', () => {
    opened()
    expect(screen.getByTestId('v2-status').textContent).toBe('41 / 300The Pond')
    expect(button('v2-back').disabled).toBe(true)
    expect(button('v2-forward').disabled).toBe(true)
  })

  it('pageTyped_Enter_GoesToItsPartOfTheBook_AsAJumpWithAWayBack', () => {
    opened()
    fireEvent.click(screen.getByTestId('v2-page'))
    const field = screen.getByRole('textbox', { name: 'Go to page' })
    fireEvent.change(field, { target: { value: '150' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(goTos()).toEqual([[{ fraction: 149.5 / 300 }, true]])
    fromPage(at(150, 1, 'nav'))
    landed()
    expect(button('v2-back').disabled).toBe(false)
    // The notice names the chapter the jump left.
    expect(screen.getByRole('button', { name: 'Go back · The Pond' })).toBeTruthy()
  })

  it('slider_LetGo_GoesThere_BackAndForwardTravelTheJump', () => {
    opened()
    const slider = screen.getByTestId('v2-slider')
    fireEvent.change(slider, { target: { value: '200' } })
    // The page follows the thumb before the book moves.
    expect(screen.getByTestId('v2-page').textContent).toBe('200 / 300')
    expect(goTos()).toEqual([])
    fireEvent.pointerUp(slider)
    fromPage(at(200, 1, 'nav'))
    landed()
    posted = []
    fireEvent.click(button('v2-back'))
    expect(goTos()).toEqual([['epubcfi(/6/82!/4/2)', true]])
    fromPage(at(41, 0, 'nav'))
    expect(button('v2-back').disabled).toBe(true)
    expect(button('v2-forward').disabled).toBe(false)
    posted = []
    fireEvent.click(button('v2-forward'))
    expect(goTos()).toEqual([['epubcfi(/6/400!/4/2)', true]])
  })

  it('goBackNotice_GoesWithATurnOrItsClose_AndBackByIt', () => {
    opened()
    fireEvent.click(screen.getByTestId('v2-page'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Go to page' }), { target: { value: '150' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Go to page' }), { key: 'Enter' })
    fromPage(at(150, 1, 'nav'))
    landed()
    posted = []
    fireEvent.click(screen.getByRole('button', { name: 'Go back · The Pond' }))
    expect(goTos()).toEqual([['epubcfi(/6/82!/4/2)', true]])
    expect(screen.queryByRole('button', { name: /^Go back/ })).toBeNull()
    // A new jump, then a turn: the notice goes.
    fromPage(at(41, 0, 'nav'))
    fireEvent.change(screen.getByTestId('v2-slider'), { target: { value: '250' } })
    fireEvent.pointerUp(screen.getByTestId('v2-slider'))
    fromPage(at(250, 1, 'nav'))
    landed()
    expect(screen.queryByRole('button', { name: /^Go back/ })).toBeTruthy()
    fromPage(at(251, 1, 'turn'))
    expect(screen.queryByRole('button', { name: /^Go back/ })).toBeNull()
  })

  it('pageTyped_OutOfTheBookOrEscape_NoMove', () => {
    opened()
    fireEvent.click(screen.getByTestId('v2-page'))
    const field = screen.getByRole('textbox', { name: 'Go to page' })
    fireEvent.change(field, { target: { value: '900' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    fireEvent.click(screen.getByTestId('v2-page'))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Go to page' }), { key: 'Escape' })
    expect(goTos()).toEqual([])
    expect(screen.getByTestId('v2-page')).toBeTruthy()
  })

  it('jumpRefused_NoLanding_NoNoticeAndNoWayBack', () => {
    // #1933: the page refuses the target (no relocate there): nothing to go back to.
    opened()
    fireEvent.click(screen.getByTestId('v2-page'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Go to page' }), { target: { value: '150' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Go to page' }), { key: 'Enter' })
    expect(screen.queryByRole('button', { name: /^Go back/ })).toBeNull()
    landed(false)
    expect(screen.queryByRole('button', { name: /^Go back/ })).toBeNull()
    expect(button('v2-back').disabled).toBe(true)
    // Another move's landing (the open's restore, a link) is no jump of the host's.
    fromPage(at(43, 0, 'nav'))
    fromPage({ type: 'goto-landed', id: 'someone-else', ok: true })
    expect(screen.queryByRole('button', { name: /^Go back/ })).toBeNull()
    expect(button('v2-back').disabled).toBe(true)
  })

  it('twoQuickJumps_TheFirstLandsTheSecondIsRefused_TheWayBackStays', () => {
    opened()
    const type = (n: string) => {
      fireEvent.click(screen.getByTestId('v2-page'))
      fireEvent.change(screen.getByRole('textbox', { name: 'Go to page' }), { target: { value: n } })
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Go to page' }), { key: 'Enter' })
    }
    type('150')
    type('200')
    const [first, second] = posted.filter((m) => m.call === 'goTo').map((m) => m.args[2])
    fromPage(at(150, 1, 'nav'))
    fromPage({ type: 'goto-landed', id: first, ok: true })
    fromPage({ type: 'goto-landed', id: second, ok: false })
    expect(button('v2-back').disabled).toBe(false)
    expect(screen.getByRole('button', { name: 'Go back · The Pond' })).toBeTruthy()
  })
})
