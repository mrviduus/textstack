import { describe, expect, it } from 'vitest'
import { readMarkAsks, readMarkPlaces, uncut } from './markPlaces.mjs'
import { quoteFinder } from './quoteFind.mjs'

const ID = '11111111-1111-4111-8111-111111111111'

describe('markPlaces: where the marks on the progress bar stand', () => {
  it('readMarkAsks_AHighlightAndAWord_Taken_TheRestDropped', () => {
    const word = { id: ID, word: 'pond', sentence: 'By the pond.', chapterKey: 'toc-1' }
    expect(readMarkAsks([{ id: ID, cfi: 'epubcfi(/6/4!/4/2)' }, word, { id: '<b>', cfi: 'epubcfi(/6/4!/4/2)' }, { id: ID, word: 'pond' }, null]))
      .toEqual([{ id: ID, cfi: 'epubcfi(/6/4!/4/2)' }, word])
    expect(readMarkAsks('x')).toEqual([])
  })

  it('uncut_ASentenceCutInAWord_ThatWordGoes_AWholeOneStays', () => {
    expect(uncut('...dow of the wood by the po...')).toBe('of the wood by the')
    expect(uncut('By the pond.')).toBe('By the pond.')
    expect(uncut('...我们今天去公园散步。他们也去了...')).toBe('我们今天去公园散步。他们也去了')
  })

  it('readMarkPlaces_Good_OrNull_AMalformedPlaceDropped', () => {
    const place = { id: ID, fraction: 0.5, index: 2, cfi: 'epubcfi(/6/4!/4/2)', chapter: 'The Pond', at: { x: 10, y: 20 } }
    expect(readMarkPlaces({ type: 'mark-places', key: 'aa', request: 'r', places: [place, { ...place, fraction: 2 }, { ...place, cfi: 'javascript:1' }, { ...place, at: { x: Infinity, y: 0 } }] }))
      .toEqual({ key: 'aa', request: 'r', places: [place, { ...place, at: null }] })
    expect(readMarkPlaces({ type: 'mark-places', key: 'aa', places: [] })).toBeNull()
  })

  it('quoteFinder_From_FindsTheNextOne_SoARepeatedSentenceIsKnown', () => {
    const find = quoteFinder(['He ran. ', 'She sat. He ran.'])
    const first = find('He ran.')!
    expect(first).toMatchObject({ startIndex: 0, startOffset: 0 })
    expect(find('He ran.', first.at + 1)).toMatchObject({ startIndex: 1, startOffset: 9 })
    expect(find('She sat.', find('She sat.')!.at + 1)).toBeNull()
  })
})
