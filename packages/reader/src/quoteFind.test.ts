import { describe, expect, it } from 'vitest'
import { quoteFinder } from './quoteFind.mjs'

describe('quoteFinder: an assistant quotation in the book text (#1903)', () => {
  it('quoteFinder_StraightApostropheInTheQuote_FindsTheCurlyOneInTheBook', () => {
    const find = quoteFinder(['Although the money is in Amazon’s bank account, ', 'Amazon does not own it.'])
    expect(find("Amazon's bank account, Amazon does")).toEqual({ startIndex: 0, startOffset: 25, endIndex: 1, endOffset: 11 })
  })

  it('quoteFinder_AQuoteOverTwoParagraphs_SpansThem', () => {
    const find = quoteFinder(['Distributed transaction: Saga', '\n  ', 'Linear order execution', ' and more'])
    expect(find('Distributed transaction: Saga\nLinear order execution')).toEqual({ startIndex: 0, startOffset: 0, endIndex: 2, endOffset: 22 })
  })

  it('quoteFinder_WordsNotInTheSection_Null', () => {
    const find = quoteFinder(['Some other text.'])
    expect(find('internal state machine')).toBeNull()
    expect(find('   ')).toBeNull()
  })
})

describe('quoteFinder: only whole words and whole characters (#1903 review)', () => {
  it('quoteFinder_AWordInsideALongerOne_SkippedForTheWholeWord', () => {
    const find = quoteFinder(['The heart of the art.'])
    expect(find('art')).toEqual({ startIndex: 0, startOffset: 17, endIndex: 0, endOffset: 20 })
  })

  it('quoteFinder_EndsOnOneDotOfAnEllipsis_NotFound', () => {
    expect(quoteFinder(['He paused… then went on.'])('He paused.')).toBeNull()
    expect(quoteFinder(['He paused… then went on.'])('He paused...')).toEqual({ startIndex: 0, startOffset: 0, endIndex: 0, endOffset: 10 })
  })
})
