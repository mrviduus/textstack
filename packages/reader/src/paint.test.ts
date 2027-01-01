import { describe, expect, it } from 'vitest'
import { PAINT_MS, paintLines } from './paint.mjs'

const box = (left: number, top: number, width = 100, height = 20) => ({ left, top, right: left + width, bottom: top + height })

describe('paintLines', () => {
  it('starts each line 40 ms after the line before it', () => {
    expect(paintLines([box(50, 0), box(0, 30), box(0, 60)])).toEqual([{ x: 50, y: 0, delay: 0 }, { x: 0, y: 30, delay: 40 }, { x: 0, y: 60, delay: 80 }])
  })
  it('grows a line that inline elements cut as one, a taller word in it too', () => {
    const at = paintLines([box(0, 30), box(100, 26, 20, 28), box(120, 30)])
    expect(at.map((a) => [a.x, a.delay])).toEqual([[0, 0], [0, 0], [0, 0]])
  })
  it('a long passage is done in 360 ms', () => {
    const at = paintLines(Array.from({ length: 30 }, (_, i) => box(0, i * 30)))
    expect(Math.max(...at.map((a) => a.delay)) + PAINT_MS).toBeLessThanOrEqual(360)
  })
  it('the top line of the next column is a new line', () => {
    expect(paintLines([box(0, 600), box(200, 0)]).map((a) => a.delay)).toEqual([0, 40])
  })
  it('right-to-left text grows from the right, a vertical line from the top', () => {
    expect(paintLines([box(100, 0), box(0, 0)], { rtl: true }).map((a) => a.x)).toEqual([200, 200])
    expect(paintLines([box(300, 10, 20, 400), box(270, 10, 20, 90)], { vertical: true })).toEqual([{ x: 300, y: 10, delay: 0 }, { x: 270, y: 10, delay: 40 }])
  })
  it('no rects, nothing to paint', () => expect(paintLines([])).toEqual([]))
})
