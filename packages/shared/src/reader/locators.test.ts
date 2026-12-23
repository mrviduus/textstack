import { describe, it, expect } from 'vitest'
import { placeToLocator, locatorToPlace } from './locators'
import { chapterAtFraction } from './bookProgress'

const position = { v: 1, chapterSlug: 'two', anchor: { prefix: 'a', exact: 'quote', suffix: 'b', startOffset: 3, endOffset: 8 }, charOffset: 3, chapterFraction: 0.4 }

describe('a reading place on V2', () => {
  it("is the reader's TextPosition as textstack-position-v1, never a CFI, and a PDF page as pdf-page", () => {
    expect(placeToLocator({ chapterSlug: 'two', positionJson: JSON.stringify(position) })).toEqual({ version: 1, scheme: 'textstack-position-v1', value: position })
    expect(placeToLocator({ chapterSlug: null, locator: 'page:12' })).toEqual({ version: 1, scheme: 'pdf-page', value: { page: 12 } })
    expect(placeToLocator({ chapterSlug: 'two' })).toEqual({ version: 1, scheme: 'textstack-position-v1', value: { v: 1, chapterSlug: 'two', chapterFraction: 0 } })
    expect(placeToLocator({ chapterSlug: null })).toBeNull()
  })

  it('reads back as the legacy place: page:N, the chapter with its TextPosition, nothing for an epub-cfi', () => {
    expect(locatorToPlace({ version: 1, scheme: 'pdf-page', value: { page: 12 } })).toEqual({ chapterSlug: null, locator: 'page:12', positionJson: null })
    expect(locatorToPlace({ version: 1, scheme: 'textstack-position-v1', value: position })).toEqual({ chapterSlug: 'two', locator: null, positionJson: JSON.stringify(position) })
    expect(locatorToPlace({ version: 1, scheme: 'textstack-position-v1', value: { v: 1, chapterSlug: 'two', chapterFraction: 0 } })?.positionJson).toBeNull()
    expect(locatorToPlace({ version: 1, scheme: 'epub-cfi', value: 'epubcfi(/6/4!/4)', quote: 'q' })).toBeNull()
  })

  it('picks the chapter at a fraction by cumulative word counts', () => {
    const items = [{ chapterKey: 'a', wordCount: 10 }, { chapterKey: 'b', wordCount: 30 }, { chapterKey: 'c', wordCount: null }]
    expect(chapterAtFraction(items, 0)).toBe('a')
    expect(chapterAtFraction(items, 0.5)).toBe('b')
    expect(chapterAtFraction(items, 1)).toBe('c')
    expect(chapterAtFraction([], 0.5)).toBeNull()
  })
})
