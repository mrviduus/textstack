import { describe, expect, it } from 'vitest'
import { quoteFinder } from './quoteFind.mjs'

describe('quoteFinder: an assistant quotation in the book text (#1903)', () => {
  it('quoteFinder_StraightApostropheInTheQuote_FindsTheCurlyOneInTheBook', () => {
    const find = quoteFinder(['Although the money is in Amazon’s bank account, ', 'Amazon does not own it.'])
    expect(find("Amazon's bank account, Amazon does")).toMatchObject({ startIndex: 0, startOffset: 25, endIndex: 1, endOffset: 11 })
  })

  it('quoteFinder_AQuoteOverTwoParagraphs_SpansThem', () => {
    const find = quoteFinder(['Distributed transaction: Saga', '\n  ', 'Linear order execution', ' and more'])
    expect(find('Distributed transaction: Saga\nLinear order execution')).toMatchObject({ startIndex: 0, startOffset: 0, endIndex: 2, endOffset: 22 })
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
    expect(find('art')).toMatchObject({ startIndex: 0, startOffset: 17, endIndex: 0, endOffset: 20 })
  })

  it('quoteFinder_EndsOnOneDotOfAnEllipsis_NotFound', () => {
    expect(quoteFinder(['He paused… then went on.'])('He paused.')).toBeNull()
    expect(quoteFinder(['He paused… then went on.'])('He paused...')).toMatchObject({ startIndex: 0, startOffset: 0, endIndex: 0, endOffset: 10 })
  })
})

describe('quoteFinder: block edges and scripts without spaces (#1903 review 2)', () => {
  it('quoteFinder_AQuoteAtTheStartOfABlock_FoundThoughNoSpaceBeforeIt', () => {
    expect(quoteFinder(['Chapter', 'One fine day'])('One fine day')).toMatchObject({ startIndex: 1, startOffset: 0, endIndex: 1, endOffset: 12 })
  })

  it('quoteFinder_ChineseText_FoundInsideASentence', () => {
    expect(quoteFinder(['我们今天去公园散步'])('去公园')).toMatchObject({ startIndex: 0, startOffset: 4, endIndex: 0, endOffset: 7 })
  })

  it('quoteFinder_ASoftHyphenInsideAWord_StillOneWord', () => {
    expect(quoteFinder(['hyphen\u00ADation is'])('ation is')).toBeNull()
  })
})
