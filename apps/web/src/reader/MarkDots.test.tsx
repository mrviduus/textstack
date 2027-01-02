import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { groupDots, onBar } from './MarkDots'
import { PageBar } from './PageBar'
import { platform } from '../platform'
import type { Dot } from './hooks/useMarkDots'

const dot = (id: string, fraction: number, extra: Partial<Dot> = {}): Dot => ({ id, fraction, index: 1, cfi: `epubcfi(/6/4!/4/${id})`, chapter: 'The Pond', at: null, color: 'green', text: `text ${id}`, ...extra })

// The track is 216 px wide at x 0: a fraction of 0.5 is at x 108.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(216)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 216, height: 24, right: 216, bottom: 24, x: 0, y: 0, toJSON: () => ({}) })
})
const press = (x: number, pointerType = 'mouse', to = x, button = 0) => {
  const slider = screen.getByTestId('v2-slider')
  // jsdom has no PointerEvent fields of its own.
  const send = (type: string, clientX: number) => fireEvent(slider, Object.assign(new MouseEvent(type, { bubbles: true, clientX, button }), { pointerType }))
  send('pointerdown', x)
  if (to !== x) send('pointermove', to)
  fireEvent.change(slider, { target: { value: String(Math.max(1, Math.round((to / 216) * 101))) } })
  send('pointerup', to)
}
function bar(dots: Dot[]) {
  const onGo = vi.fn()
  const onMark = vi.fn()
  const ui = (hidden: boolean) => <MemoryRouter><PageBar pages={{ page: 1, pages: 101 }} onGo={onGo} dots={dots} onMark={onMark} hidden={hidden} /></MemoryRouter>
  const view = render(ui(false))
  return { onGo, onMark, hide: () => view.rerender(ui(true)) }
}

describe('the dots of the progress bar', () => {
  it('groupDots_NearOnesJoin_AndAHundredStayApart', () => {
    expect(groupDots([dot('b', 0.52), dot('a', 0.5), dot('c', 0.9)], 101, 216).map((g) => g.dots.map((d) => d.id))).toEqual([['a', 'b'], ['c']])
    const many = groupDots(Array.from({ length: 300 }, (_, i) => dot(String(i), i / 300)), 101, 216)
    const at = many.map((g) => g.at * 200)
    expect(Math.min(...at.slice(1).map((x, i) => x - at[i]))).toBeGreaterThanOrEqual(16)
    expect(many.flatMap((g) => g.dots)).toHaveLength(300)
  })

  it('onBar_AMarkIsWhereTheThumbIsOnItsPage', () => {
    // Page n of N: the thumb is at (n - 1) / (N - 1). A mark at the start of page 51 of 101 is in the middle.
    expect(onBar(50 / 101, 101)).toBeCloseTo(0.5)
    expect(onBar(1, 101)).toBe(1)
    expect(onBar(0.5, 1)).toBe(0)
  })

  it('aClickWithAMouse_GoesToTheMark_NotToThePage', () => {
    const { onGo, onMark } = bar([dot('a', 0.5)])
    press(108)
    expect(onMark).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
    expect(onGo).not.toHaveBeenCalled()
  })

  it('aFinger_TheFirstTapSaysWhatItIs_TheSecondGoes', () => {
    const { onGo, onMark } = bar([dot('a', 0.5)])
    press(112, 'touch')
    expect(screen.getByTestId('mark-tip')).toHaveTextContent('text aThe Pond')
    expect(onMark).not.toHaveBeenCalled()
    press(112, 'touch')
    expect(onMark).toHaveBeenCalledTimes(1)
    expect(onGo).not.toHaveBeenCalled()
    expect(screen.queryByTestId('mark-tip')).toBeNull()
  })

  it('aGroup_SaysHowMany_ItsListGoesToEach_EscapeClosesIt', () => {
    const { onMark } = bar([dot('a', 0.5), dot('b', 0.51), dot('c', 0.52, { color: null, text: 'pond' })])
    press(108)
    expect(screen.getByText('2 highlights, 1 word')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('mark-tip')).toBeNull()
    press(108)
    fireEvent.click(screen.getByRole('button', { name: /pond/ }))
    expect(onMark).toHaveBeenCalledWith(expect.objectContaining({ id: 'c' }))
  })

  it('aDragThatStartsOnADot_IsADrag', () => {
    const { onGo, onMark } = bar([dot('a', 0.5)])
    press(108, 'mouse', 180)
    expect(onGo).toHaveBeenCalledWith(84)
    expect(onMark).not.toHaveBeenCalled()
  })

  it('anOpenList_ClosesWhenTheBarsHide_AndWithTheAndroidBackKey', () => {
    let back = () => {}
    vi.spyOn(platform, 'onBackButton').mockImplementation((h) => { back = h; return () => {} })
    const { hide } = bar([dot('a', 0.5), dot('b', 0.51)])
    press(108)
    act(() => back())
    expect(screen.queryByTestId('mark-tip')).toBeNull()
    press(108)
    expect(screen.getByTestId('mark-tip')).toBeInTheDocument()
    hide()
    expect(screen.queryByTestId('mark-tip')).toBeNull()
  })

  it('anotherMouseButton_DoesNothing', () => {
    const { onMark } = bar([dot('a', 0.5)])
    press(108, 'mouse', 108, 2)
    expect(onMark).not.toHaveBeenCalled()
  })
})
