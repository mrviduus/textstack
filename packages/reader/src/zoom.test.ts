import { describe, expect, it } from 'vitest'
import { isZoom, parseZoom, readZoom, zoomKey, zoomStep } from './zoom.mjs'

// #1921: a fixed-layout book's zoom, what the page sets and the host keeps.
describe('zoom', () => {
  it('zoomStep_InAndOut_ByAQuarterKeptInRange', () => {
    expect(zoomStep(1, 1)).toBe(1.25)
    expect(zoomStep(1, -1)).toBe(0.8)
    expect(zoomStep(3.9, 1)).toBe(4)
    expect(zoomStep(0.3, -1)).toBe(0.25)
    // A fit beyond the range: a step never moves the other way.
    expect(zoomStep(0.2, -1)).toBeNull()
    expect(zoomStep(5, 1)).toBeNull()
    expect(zoomStep(0.2, 1)).toBe(0.25)
  })

  it('zoomKey_CtrlOrCmdWithPlusMinusOrZero_ElseNotOurs', () => {
    expect(zoomKey({ key: '=', metaKey: true })).toBe('in')
    expect(zoomKey({ key: '+', ctrlKey: true })).toBe('in')
    expect(zoomKey({ key: '-', ctrlKey: true })).toBe('out')
    expect(zoomKey({ key: '0', metaKey: true })).toBe('fit-page')
    expect(zoomKey({ key: '=' })).toBeNull()
    expect(zoomKey({ key: '=', ctrlKey: true, altKey: true })).toBeNull()
    expect(zoomKey({ key: 'a', ctrlKey: true })).toBeNull()
  })

  it('readZoom_UntrustedMessage_OnlyAFitOrAScaleInRangeWithAWholePercent', () => {
    expect(readZoom({ type: 'zoom', zoom: 'fit-width', percent: 140 })).toEqual({ zoom: 'fit-width', percent: 140 })
    expect(readZoom({ type: 'zoom', zoom: 1.5, percent: 150 })).toEqual({ zoom: 1.5, percent: 150 })
    for (const m of [{ type: 'zoom', zoom: 9, percent: 900 }, { type: 'zoom', zoom: 'big', percent: 1 }, { type: 'zoom', zoom: 1, percent: 1.5 }, { type: 'zoom', zoom: 1, percent: 0 }, null])
      expect(readZoom(m)).toBeNull()
  })

  it('parseZoom_StoredString_BackOrNull', () => {
    expect(parseZoom('fit-width')).toBe('fit-width')
    expect(parseZoom('1.25')).toBe(1.25)
    expect([parseZoom(''), parseZoom('0'), parseZoom('7'), parseZoom(null), parseZoom('fit')]).toEqual([null, null, null, null, null])
    expect(isZoom(Number.NaN)).toBe(false)
  })
})
