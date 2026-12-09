import { describe, expect, it } from 'vitest'
import { placeCard } from './ReaderCard'

// The card next to the word on a wide screen: below the word when it fits, else above, never off the screen, and it
// keeps its side while it grows (Explain streams), so it never jumps over the word.

const view = { w: 1200, h: 800 }
const card = { w: 360, h: 200 }
const word = (x: number, y: number) => ({ x, y, w: 40, h: 20 })

describe('placeCard', () => {
  it('roomBelow_UnderTheWord_CentredOnIt', () => {
    expect(placeCard(word(500, 100), card, view)).toEqual({ top: 128, left: 340, maxHeight: 664, side: 'below' })
  })

  it('noRoomBelow_AboveTheWord', () => {
    const p = placeCard(word(500, 700), card, view)
    expect(p.side).toBe('above')
    expect(p.top).toBe(700 - 8 - 200)
  })

  it('roomOnNoSide_TheSideWithMoreRoom_HeightCappedToIt', () => {
    const p = placeCard(word(500, 300), { w: 360, h: 900 }, view)
    expect(p).toMatchObject({ side: 'below', top: 328, maxHeight: 464 })
  })

  it('aSelectionOfMostOfThePage_TheCardOverTheTextAtTheBottom', () => {
    const p = placeCard({ x: 300, y: 50, w: 600, h: 700 }, card, view)
    expect(p).toMatchObject({ side: 'over', top: 800 - 8 - 200, maxHeight: 400 })
  })

  it('aRectPastTheView_OnlyItsVisiblePartCounts', () => {
    const p = placeCard({ x: 500, y: 200, w: 40, h: 2000 }, card, view)
    expect(p.top).toBeLessThan(view.h)
    expect(p.side).toBe('above')
  })

  it('aWordAtTheEdge_TheCardStaysOnTheScreen', () => {
    expect(placeCard(word(5, 100), card, view).left).toBe(8)
    expect(placeCard(word(1180, 100), card, view).left).toBe(1200 - 360 - 8)
  })

  it('aGrowingCard_KeepsItsSide_AndScrolls', () => {
    const first = placeCard(word(500, 500), card, view)
    expect(first.side).toBe('below')
    const grown = placeCard(word(500, 500), { w: 360, h: 600 }, view, first.side)
    expect(grown).toMatchObject({ side: 'below', top: 528, maxHeight: 264 })
  })
})
