import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { StarField } from '../StarField'

/** Each line of a constellation is one `stroke`. */
const ctx = { setTransform: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() }
let reduced = false
const move = (pointerType = 'mouse') => { fireEvent.pointerMove(window, { clientX: 500, clientY: 400, pointerType }); vi.runAllTimers() }

describe('The stars of the landing page', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    reduced = false
    vi.stubGlobal('matchMedia', () => ({ get matches() { return reduced }, addEventListener: () => {} }))
    vi.stubGlobal('ResizeObserver', class { constructor(private run: () => void) {} observe() { this.run() } disconnect() {} })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, width: 1000, height: 800 } as DOMRect)
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('makes a constellation at the mouse, draws one frame for it, and forgets it when the mouse leaves', () => {
    render(<StarField still={false} />)
    expect(ctx.clearRect).toHaveBeenCalledTimes(1)
    move()
    expect(ctx.clearRect).toHaveBeenCalledTimes(2)
    expect(ctx.stroke.mock.calls.length).toBeGreaterThan(0)
    expect(vi.getTimerCount()).toBe(0)

    ctx.stroke.mockClear()
    fireEvent.pointerLeave(document.documentElement)
    vi.runAllTimers()
    expect(ctx.clearRect).toHaveBeenCalledTimes(3)
    expect(ctx.stroke).not.toHaveBeenCalled()
  })

  it('stays as it is for a touch, with reduced motion, and while the motion is paused', () => {
    const { rerender } = render(<StarField still={false} />)
    move('touch')
    reduced = true
    move()
    reduced = false
    rerender(<StarField still />)
    ctx.clearRect.mockClear()
    move()
    expect(ctx.clearRect).not.toHaveBeenCalled()
    expect(ctx.stroke).not.toHaveBeenCalled()
  })
})
