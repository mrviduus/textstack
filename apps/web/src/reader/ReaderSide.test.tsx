import { act, fireEvent, render, screen } from '@testing-library/react'
import { createRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const shell = vi.hoisted(() => ({ back: [] as (() => void)[], edgeHandle: vi.fn(), appShell: true }))
vi.mock('../platform', () => ({
  platform: {
    get appShell() { return shell.appShell },
    edgeHandle: shell.edgeHandle,
    onBackButton: (h: () => void) => {
      shell.back.push(h)
      return () => { shell.back.splice(shell.back.indexOf(h), 1) }
    },
  },
}))

import { ReaderSide } from './ReaderSide'
import { useUnseen } from './hooks/useUnseen'

const TOC = [{ index: 0, depth: 0, label: 'The Pond' }, { index: 1, depth: 0, label: 'The Woods' }]
const onGo = vi.fn()
const onFeedback = vi.fn()
const handleRef = createRef<HTMLButtonElement>()
type Extra = Partial<Parameters<typeof ReaderSide>[0]>

function Host({ extra, toc = TOC }: { extra?: Extra; toc?: typeof TOC }) {
  const [live, setLive] = useState(false)
  const { unseen, add, seen } = useUnseen('sha')
  return (
    <>
      <button onClick={() => { add('words', 'w1'); add('highlights', 'gone') }}>save</button>
      <ReaderSide live={live} onLive={setLive} reading rest={false} hidden={false} pulse={0} handle={handleRef} title="Walden"
        lists={{ toc: toc as never, tocIndex: 1, onGo, highlights: { items: [], noteOf: () => null, onGo: vi.fn() }, words: { toc: [], currentKey: null, words: [{ id: 'w1', word: 'pond', chapterKeys: [], chapterKey: null } as never], failed: false } }}
        settings={{ settings: { theme: 'light', fontSize: 20, fontFamily: 'textstack', lineHeight: 1.6, textAlign: 'book' } as never, onUpdate: vi.fn(), typography: true }}
        discussLabel="Discuss" onFeedback={onFeedback} unseen={unseen} onSeen={seen} searchAsked={0} {...extra} />
    </>
  )
}
const handle = () => screen.getByTestId('side-handle')
const menu = () => screen.queryByRole('dialog', { name: 'Menu' })
/** jsdom has no PointerEvent fields: a mouse event with them. */
function pointer(type: string, x: number, y: number, at: number, target: Element = handle()) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperties(e, { pointerId: { value: 1 }, timeStamp: { value: at } })
  act(() => { target.dispatchEvent(e) })
}
const wait = (ms = 500) => act(() => { vi.advanceTimersByTime(ms) })
/** From the handle to the left by `steps` of [x, time]. */
function pull(...steps: [number, number][]) {
  pointer('pointerdown', 1020, 500, 0)
  for (const [x, at] of steps) pointer('pointermove', x, 500, at)
  const [x, at] = steps[steps.length - 1] ?? [1020, 20]
  pointer('pointerup', x, 500, at + 5)
}

describe('the side menu', () => {
  beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); shell.appShell = true })
  afterEach(() => { vi.useRealTimers(); shell.back.length = 0; vi.clearAllMocks() })

  it('tap_OpensOnTheContents_TheCurrentChapterHasTheFocus', () => {
    render(<Host />)
    expect(screen.queryByTestId('reader-side')).toBeNull()
    pull()
    expect(menu()).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Contents' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'The Woods' })).toHaveFocus()
  })

  it('pull_TheMenuIsUnderTheFinger_AndAShortSlowOneGoesBack', () => {
    render(<Host />)
    pointer('pointerdown', 1020, 500, 0)
    pointer('pointermove', 1020 - innerWidth * 0.2, 500, 900)
    expect(screen.getByTestId('reader-side').style.transform).toBe('translateX(80%)')
    expect(menu(), 'not a dialog while a finger has it').toBeNull()
    pointer('pointerup', 1020 - innerWidth * 0.2, 500, 1200)
    wait()
    expect(screen.queryByTestId('reader-side')).toBeNull()
  })

  it.each([
    ['a short quick flick', [[960, 20]] as [number, number][], true],
    ['far and slow', [[600, 2000]] as [number, number][], true],
    ['far, then a quick flick back', [[500, 400], [600, 420]] as [number, number][], false],
  ])('release_%s', (_, steps, opens) => {
    render(<Host />)
    pull(...steps)
    wait()
    expect(!!menu()).toBe(opens)
  })

  it('scrollThatBeginsOnTheHandle_DoesNotOpen', () => {
    render(<Host />)
    pointer('pointerdown', 1020, 500, 0)
    pointer('pointerup', 1020, 440, 80)
    wait()
    expect(menu()).toBeNull()
  })

  it('androidTakesTheSwipe_ItsBackOpensTheMenu_AndNoBackClosesIt', () => {
    render(<Host />)
    pointer('pointerdown', 1020, 500, 0)
    pointer('pointercancel', 1020, 500, 40)
    expect(shell.back).toHaveLength(1)
    act(() => shell.back[0]())
    expect(menu()).not.toBeNull()
    wait()
    // The next Back closes it.
    act(() => shell.back[shell.back.length - 1]())
    wait()
    expect(screen.queryByTestId('reader-side')).toBeNull()
    pointer('pointerdown', 1020, 500, 0)
    pointer('pointercancel', 1020, 500, 40)
    wait(1300)
    wait()
    expect(screen.queryByTestId('reader-side')).toBeNull()
    expect(shell.back).toHaveLength(0)
  })

  it('pushToTheRight_Closes_AndIsNotATapOnARow', () => {
    render(<Host />)
    pull()
    wait()
    const row = screen.getByRole('button', { name: 'The Pond' })
    pointer('pointerdown', 100, 300, 0, row)
    pointer('pointermove', 120, 302, 20, row)
    pointer('pointermove', 700, 304, 60, row)
    pointer('pointerup', 700, 304, 65, row)
    fireEvent.click(row)
    wait()
    expect(onGo).not.toHaveBeenCalled()
    expect(screen.queryByTestId('reader-side')).toBeNull()
  })

  it('chapter_GoesThere_AndTheMenuCloses', () => {
    render(<Host />)
    pull()
    wait()
    fireEvent.click(screen.getByRole('button', { name: 'The Pond' }))
    expect(onGo).toHaveBeenCalledWith(TOC[0])
    expect(menu()).toBeNull()
  })

  it('newWord_CountedUntilItsSectionIsOpen_AMarkThatIsGoneIsNotCounted', () => {
    const view = render(<Host />)
    fireEvent.click(screen.getByText('save'))
    expect(handle()).toHaveAccessibleName('Menu, 1 new')
    // Kept on the device.
    view.unmount()
    render(<Host />)
    pull()
    wait()
    fireEvent.click(screen.getByRole('tab', { name: 'Words, 1 new' }))
    expect(document.querySelector('[data-new]')).toHaveTextContent('pond')
    expect(screen.getByRole('tab', { name: 'Words' })).toHaveAttribute('aria-selected', 'true')
    expect(handle()).toHaveAccessibleName('Menu')
  })

  it('noContents_OpensOnTheFirstSectionOffered_NoIconOfTheContents', () => {
    render(<Host toc={[]} />)
    pull()
    expect(screen.getByRole('heading', { name: 'Words' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Contents' })).toBeNull()
  })

  it('offline_TheAssistantSaysWhatItNeeds_Guest_NoReport', () => {
    render(<Host extra={{ discuss: 'offline', onFeedback: undefined }} />)
    pull()
    fireEvent.click(screen.getByRole('button', { name: 'Discuss' }))
    expect(screen.getByRole('status')).toHaveTextContent('Your assistant needs the internet.')
    expect(screen.queryByRole('button', { name: 'Report a problem' })).toBeNull()
  })

  it('edge_AndroidLeavesTheHandle_OnlyWhileItShows', () => {
    const view = render(<Host />)
    expect(shell.edgeHandle).toHaveBeenLastCalledWith({ top: 0, width: 0, height: 0 })
    pull()
    expect(shell.edgeHandle).toHaveBeenLastCalledWith(null)
    view.unmount()
    render(<Host extra={{ hidden: true }} />)
    pull()
    expect(menu(), 'a card is open').toBeNull()
  })
})
