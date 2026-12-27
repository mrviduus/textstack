import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k.replace('home.map.', '') }) }))

import { AssistantMap } from '../AssistantMap'

// The SVG has no size here, so one unit of it is one pixel, and TextStack is at 0,0. Read is at 0,-100.
const NEAR_READ = { clientX: 20, clientY: -90, pointerType: 'mouse' }
let reduced = false
let renders = 0

const show = () => render(<Profiler id="map" onRender={() => { renders++ }}><AssistantMap /></Profiler>).container
const stage = () => document.querySelector('.home-map__stage')!
const lit = () => [...document.querySelectorAll('li[data-on] strong')].map(e => e.textContent)
const readStar = () => {
  const dot = document.querySelectorAll('.home-map__dot')[0]
  return [Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy'))]
}
const settle = () => act(() => { vi.advanceTimersByTime(3000) })

describe('The constellation of the landing page', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    reduced = false
    renders = 0
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

  it('answers the pointer near a star, goes back to rest, and renders nothing', () => {
    show()
    fireEvent.pointerMove(stage(), NEAR_READ)
    settle()
    expect(lit()).toEqual(['read'])
    expect(document.querySelectorAll('.home-map__star[data-on]')).toHaveLength(1)
    expect(readStar()[0]).toBeGreaterThan(1)
    expect(readStar()[1]).toBeGreaterThan(-100)

    fireEvent.pointerLeave(stage(), { pointerType: 'mouse' })
    settle()
    expect(lit()).toEqual([])
    expect(readStar()).toEqual([0, -100])
    expect(vi.getTimerCount()).toBe(0)
    expect(renders).toBe(1)
  })

  it('shows the description of a tapped star, and a tap away closes it', () => {
    show()
    fireEvent.pointerMove(stage(), { ...NEAR_READ, pointerType: 'touch' })
    expect(lit()).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: /^learn/ }))
    expect(lit()).toEqual(['learn'])
    fireEvent.click(stage(), { clientX: 0, clientY: 0 })
    expect(lit()).toEqual([])
  })

  it('gives a keyboard visitor each description', () => {
    show()
    const reflect = screen.getByRole('button', { name: /^reflect/ })
    fireEvent.keyDown(document.body, { key: 'Tab' })
    act(() => reflect.focus())
    fireEvent.keyUp(reflect, { key: 'Tab' })
    expect(lit()).toEqual(['reflect'])
    expect(document.getElementById(reflect.getAttribute('aria-describedby')!)?.textContent).toBe('reflectText')
    // The mouse in the middle, away from all the stars, does not take the description away.
    fireEvent.pointerMove(stage(), { clientX: 0, clientY: 0, pointerType: 'mouse' })
    expect(lit()).toEqual(['reflect'])
    act(() => reflect.blur())
    expect(lit()).toEqual([])
  })

  it('moves no star with reduced motion, and still shows the description', () => {
    reduced = true
    show()
    fireEvent.pointerMove(stage(), NEAR_READ)
    settle()
    expect(lit()).toEqual(['read'])
    expect(readStar()).toEqual([0, -100])
  })
})
