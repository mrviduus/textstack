import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderHost, hostNavKey, type HostBook } from './ReaderHost'

// #1260: the V2 reader's settings on the web, driven through a fake frame as ReaderHost.chrome.test.tsx.

const KEY = 'v2reader.settings'
const DEFAULTS = { fontSize: 20, lineHeight: 1.6, fontFamily: 'serif', textAlign: 'book', theme: 'light' }
const frame = () => screen.getByTitle('Book text') as HTMLIFrameElement
let posted: { call: string; args: unknown[] }[]
const sent = () => posted.filter((m) => m.call === 'settings').map((m) => m.args[0])

beforeEach(() => {
  localStorage.clear()
  posted = []
})

function mount() {
  const book: HostBook = { bytes: new ArrayBuffer(8), name: 'a.epub' }
  const view = render(<MemoryRouter><ReaderHost book={book} idleHeading="idle" /></MemoryRouter>)
  vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(((m: { call: string; args: unknown[] }) => { posted.push(m) }) as never)
  return view
}
function fromPage(m: object) {
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), origin: location.origin, source: frame().contentWindow })) })
}
function opened(reflowable = true) {
  const view = mount()
  fromPage({ type: 'ready' })
  fromPage({ type: 'opened', title: 'Walden', reflowable, book: { sha256: 'aa', size: 8, name: '1/a.epub' } })
  return view
}
const openPanel = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More options' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reading settings' }))
  return within(screen.getByTestId('v2-settings'))
}

describe('ReaderHost settings', () => {
  it('ready_NothingStored_SendsTheDefaultsBeforeTheOpen', () => {
    mount()
    fromPage({ type: 'ready' })
    expect(sent()).toEqual([DEFAULTS])
    expect(posted.findIndex((m) => m.call === 'settings')).toBeLessThan(posted.findIndex((m) => m.call === 'openBytes'))
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('ready_StoredChoices_Restored_ThemeOnTheBars', () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'dark', fontSize: 24 }))
    mount()
    fromPage({ type: 'ready' })
    expect(sent()).toEqual([{ ...DEFAULTS, theme: 'dark', fontSize: 24 }])
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it.each([['{'], ['"dark"'], [JSON.stringify({ theme: 'neon', fontSize: '24', fontFamily: 'system', ttsVoiceEn: 'x' })]])('ready_Stored%s_MalformedOrOlder_Defaults', (stored) => {
    localStorage.setItem(KEY, stored)
    mount()
    fromPage({ type: 'ready' })
    expect(sent()).toEqual([DEFAULTS])
  })

  it('beforeReady_NothingIsSent', () => {
    mount()
    expect(sent()).toEqual([])
  })

  it('change_AppliedLive_StoredAsTheChoiceOnly', () => {
    opened()
    posted = []
    const panel = openPanel()
    fireEvent.click(panel.getByRole('button', { name: 'Dark' }))
    fireEvent.click(panel.getByRole('button', { name: 'Larger text' }))
    expect(sent()).toEqual([{ ...DEFAULTS, theme: 'dark' }, { ...DEFAULTS, theme: 'dark', fontSize: 22 }])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ theme: 'dark', fontSize: 22 })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(panel.getByTestId('v2-font-size').textContent).toBe('22px')
    // The font row opens the list (owner 2026-12-17): TextStack first, each name in its own font.
    fireEvent.click(panel.getByRole('button', { name: /Font/ }))
    expect(panel.getAllByRole('group', { name: 'Font' })[0].textContent).toBe("TextStackLiterataSansOpenDyslexicBook's font")
    fireEvent.click(panel.getByRole('button', { name: 'OpenDyslexic' }))
    // The list closes with the choice; the focus goes back to its row, never out of the panel.
    expect(document.activeElement).toBe(panel.getByRole('button', { name: /Font/ }))
    fireEvent.click(panel.getByRole('button', { name: '1.8' }))
    fireEvent.click(panel.getByRole('button', { name: 'Justify' }))
    expect(sent().slice(-1)[0]).toEqual({ fontSize: 22, lineHeight: 1.8, fontFamily: 'dyslexic', textAlign: 'justify', theme: 'dark' })
    // Nothing of the legacy reader's dead settings is offered.
    expect(panel.queryByText(/tts|voice|auto-save/i)).toBeNull()
  })

  it('choice_OneControl_ThePillIsUnderTheChosenOption', () => {
    opened()
    const align = openPanel().getByRole('group', { name: 'Text align' })
    expect(align.style.getPropertyValue('--at')).toBe('0')
    fireEvent.click(within(align).getByRole('button', { name: 'Justify' }))
    expect(align.style.getPropertyValue('--at')).toBe('3')
    expect(within(align).getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['Justify'])
  })

  it('switch_ATapOnItsTextTurnsIt_Once', () => {
    opened()
    const panel = openPanel()
    const glosses = panel.getByRole('switch', { name: 'Inline translations' })
    expect(glosses).toHaveAccessibleDescription('Show translations for saved words')
    expect(glosses).toBeChecked()
    fireEvent.click(panel.getByText('Show translations for saved words'))
    expect(glosses).not.toBeChecked()
    fireEvent.click(glosses)
    expect(glosses).toBeChecked()
  })

  it('fontSize_StopsAtItsEnds', () => {
    localStorage.setItem(KEY, JSON.stringify({ fontSize: 28 }))
    opened()
    const panel = openPanel()
    expect((panel.getByRole('button', { name: 'Larger text' }) as HTMLButtonElement).disabled).toBe(true)
    expect((panel.getByRole('button', { name: 'Smaller text' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('fixedLayout_TypographyDisabled_ThemeStillApplies', () => {
    opened(false)
    posted = []
    const panel = openPanel()
    expect((panel.getByTestId('v2-settings-typography') as HTMLFieldSetElement).disabled).toBe(true)
    fireEvent.click(panel.getByRole('button', { name: 'Sepia' }))
    expect(sent()).toEqual([{ ...DEFAULTS, theme: 'sepia' }])
  })

  it('fixedLayout_OpensAtTheZoomKeptForThisBook_ThePagesZoomShownAndKept', () => {
    // #1921: kept per book file on this device.
    localStorage.setItem('v2reader:zoom:aa', 'fit-width')
    opened(false)
    expect(posted.filter((m) => m.call === 'zoom').map((m) => m.args)).toEqual([['fit-width']])
    fromPage({ type: 'zoom', zoom: 1.5, percent: 150 })
    const panel = openPanel()
    expect(panel.getByTestId('v2-zoom-percent').textContent).toBe('150%')
    expect(localStorage.getItem('v2reader:zoom:aa')).toBe('1.5')
    posted = []
    fireEvent.click(panel.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(panel.getByRole('button', { name: 'Page width' }))
    expect(posted.filter((m) => m.call === 'zoom').map((m) => m.args)).toEqual([['in'], ['fit-width']])
  })

  it('fixedLayout_CtrlPlusOnTheHost_ZoomsTheBookNotTheBrowser', () => {
    opened(false)
    posted = []
    const e = new KeyboardEvent('keydown', { key: '=', metaKey: true, cancelable: true })
    act(() => { dispatchEvent(e) })
    expect(e.defaultPrevented).toBe(true)
    expect(posted.filter((m) => m.call === 'zoom').map((m) => m.args)).toEqual([['in']])
  })

  it('reflowable_CtrlPlusOnTheHost_NoZoomTheBrowsersKey', () => {
    opened()
    expect(posted.some((m) => m.call === 'zoom')).toBe(false)
    const e = new KeyboardEvent('keydown', { key: '=', metaKey: true, cancelable: true })
    act(() => { dispatchEvent(e) })
    expect(e.defaultPrevented).toBe(false)
    expect(openPanel().queryByTestId('v2-zoom')).toBeNull()
  })

  it('reflowable_TypographyEnabled', () => {
    opened()
    expect((openPanel().getByTestId('v2-settings-typography') as HTMLFieldSetElement).disabled).toBe(false)
  })

  it('escapeOrClose_ClosesThePanel', () => {
    opened()
    fireEvent.keyDown(openPanel().getByRole('button', { name: 'Dark' }), { key: 'Escape' })
    expect(screen.queryByTestId('v2-settings')).toBeNull()
    fireEvent.click(openPanel().getByRole('button', { name: 'Close reading settings' }))
    expect(screen.queryByTestId('v2-settings')).toBeNull()
  })

  // #1260 review: the panel is modal; a page key on one of its buttons must not turn (and save) the page behind it.
  it('panelOpen_PageKeysOnItsControls_DoNotTurnThePage_EscapeStillCloses', () => {
    opened()
    posted = []
    const panel = openPanel()
    for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp']) fireEvent.keyDown(panel.getByRole('button', { name: 'Dark' }), { key })
    expect(posted.filter((m) => m.call === 'next' || m.call === 'prev')).toEqual([])
    fireEvent.keyDown(panel.getByRole('button', { name: 'Dark' }), { key: 'Escape' })
    expect(screen.queryByTestId('v2-settings')).toBeNull()
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(posted.filter((m) => m.call === 'next' || m.call === 'prev').map((m) => m.call)).toEqual(['next'])
  })

  it('hostNavKey_InsideAnyDialog_EscapeOnly', () => {
    const dialog = document.body.appendChild(document.createElement('div'))
    dialog.setAttribute('role', 'dialog')
    const button = dialog.appendChild(document.createElement('button'))
    const at = (key: string) => hostNavKey({ key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, repeat: false, target: button })
    for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End']) expect(at(key)).toBeNull()
    expect(at('Escape')?.key).toBe('Escape')
    dialog.remove()
  })

  it('unmount_TheThemeLeavesTheDocument', () => {
    localStorage.setItem(KEY, JSON.stringify({ theme: 'sepia' }))
    const view = mount()
    expect(document.documentElement.dataset.theme).toBe('sepia')
    view.unmount()
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })
})
