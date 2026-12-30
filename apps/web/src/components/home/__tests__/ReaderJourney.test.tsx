import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k.replace('home.demo.', '') }) }))

import { ReaderJourney } from '../ReaderJourney'

let reduced = false
/** The visitor sees this many pixels of the phone (660 px) on a screen of `view` pixels. */
let look: (height: number, view?: number) => void = () => {}
class Observer {
  constructor(seen: (entries: object[]) => void) {
    look = (height, view = 800) => act(() => seen([{ intersectionRect: { height }, boundingClientRect: { height: 660 }, rootBounds: { height: view } }]))
  }
  observe() {}
  disconnect() {}
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const stage = () => document.querySelector('[aria-current="step"] strong')?.textContent
const wait = (ms: number) => { for (let t = 0; t < ms; t += 100) act(() => { vi.advanceTimersByTime(100) }) }

describe('The journey of a reader on the landing page', () => {
  const fetch = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    reduced = false
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
    vi.stubGlobal('IntersectionObserver', Observer)
    vi.stubGlobal('fetch', fetch)
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

  it('goes from the library to the review by hand, keeps the focus on the next control, and sends nothing', () => {
    const { container } = render(<ReaderJourney />)
    expect(stage()).toBe('read')
    press(/continue/)
    press('passage')
    expect(stage()).toBe('understand')
    press('reader.selectionToolbar.explain')
    expect(screen.getByText('explanation')).toBeTruthy()
    press('reader.selectionToolbar.highlightPink')
    expect(container.querySelector('mark')?.dataset.color).toBe('pink')
    fireEvent.click(document.activeElement!)
    expect(stage()).toBe('discuss')
    expect(screen.getByText('simulated')).toBeTruthy()
    fireEvent.click(document.activeElement!)
    expect(screen.getByText('answer')).toBeTruthy()
    fireEvent.click(document.activeElement!)
    expect(stage()).toBe('keep')
    expect(container.querySelector('mark')?.dataset.color).toBe('pink')
    fireEvent.click(document.activeElement!)
    expect(stage()).toBe('review')
    fireEvent.click(document.activeElement!)
    press('vocabulary.review.almost')
    expect(screen.getByText('doneTitle')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'replay' }))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('opens a stage by its name, pauses, and keeps the focus on the name', () => {
    render(<ReaderJourney />)
    look(600)
    const discuss = screen.getByRole('button', { name: 'discuss' })
    act(() => discuss.focus())
    fireEvent.click(discuss)
    expect(stage()).toBe('discuss')
    expect(document.activeElement).toBe(discuss)
    wait(60_000)
    expect(stage()).toBe('discuss')
    press('read')
    expect(screen.getByRole('button', { name: /continue/ })).toBeTruthy()
  })

  it('shows no highlight that the visitor did not make', () => {
    const { container } = render(<ReaderJourney />)
    press(/continue/)
    press('v2Reader.discussAssistant')
    press('send')
    press('save')
    expect(stage()).toBe('keep')
    expect(container.querySelector('mark')).toBeNull()
  })

  it('plays once when it comes on the screen, waits off the screen, and stops at the end', () => {
    render(<ReaderJourney />)
    wait(60_000)
    expect(stage()).toBe('read')

    look(600)
    wait(8_000)
    expect(stage()).toBe('understand')
    look(0)
    wait(60_000)
    expect(stage()).toBe('understand')

    look(600)
    wait(60_000)
    expect(screen.getByText('doneTitle')).toBeTruthy()
    look(0)
    look(300, 320)
    wait(60_000)
    expect(screen.getByText('doneTitle')).toBeTruthy()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('plays on a screen lower than half of the phone', () => {
    render(<ReaderJourney />)
    look(300, 320)
    wait(60_000)
    expect(screen.getByText('doneTitle')).toBeTruthy()
  })

  it('keeps the control under a finger, and the color that the visitor chose', () => {
    const { container } = render(<ReaderJourney />)
    look(600)
    const next = screen.getByRole('button', { name: /continue/ })
    fireEvent.pointerDown(next)
    wait(10_000)
    fireEvent.pointerUp(next)
    fireEvent.click(next)
    press('passage')
    press('reader.selectionToolbar.highlightGreen')
    press('v2Reader.backToLibrary')
    press(/continue/)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'passage' }))
    press('play')
    wait(20_000)
    expect(stage()).toBe('discuss')
    wait(4_000)
    expect(container.querySelector('mark')?.dataset.color).toBe('green')
  })

  it('pauses when the visitor uses the phone, goes on with Play, and Replay starts from nothing', () => {
    const { container } = render(<ReaderJourney />)
    look(600)
    press(/continue/)
    wait(60_000)
    expect(screen.getByRole('button', { name: 'passage' })).toBeTruthy()

    press('play')
    wait(12_000)
    expect(container.querySelector('mark')?.dataset.color).toBe('yellow')

    press('replay')
    expect(stage()).toBe('read')
    expect(screen.getByRole('button', { name: /continue/ })).toBeTruthy()
    press(/continue/)
    expect(container.querySelector('mark')).toBeNull()
  })

  it('starts nothing by itself while the motion of the page is paused', () => {
    render(<ReaderJourney still />)
    look(600)
    wait(60_000)
    expect(stage()).toBe('read')
    press('play')
    wait(60_000)
    expect(stage()).toBe('review')
  })

  it('stops when the visitor pauses the motion of the page', () => {
    const { rerender } = render(<ReaderJourney />)
    look(600)
    wait(3_000)
    rerender(<ReaderJourney still />)
    wait(60_000)
    expect(stage()).toBe('read')
    expect(screen.getByRole('button', { name: 'play' })).toBeTruthy()
  })

  it('starts nothing by itself with reduced motion, and Play still works', () => {
    reduced = true
    render(<ReaderJourney />)
    look(600)
    wait(60_000)
    expect(stage()).toBe('read')
    press('replay')
    wait(60_000)
    expect(stage()).toBe('read')
    press('play')
    wait(60_000)
    expect(stage()).toBe('review')
  })
})
