import { describe, expect, it } from 'vitest'
import { columnsOf, fitLabel, longestLine } from './labelPlace.mjs'

// A phone page: 400 px, the text 28 px from each side, the next page's column 400 px on.
const phone = columnsOf({ columnWidth: '343px', columnGap: '56px', paddingLeft: '28px', paddingRight: '28px' }, { left: 0, width: 400 })
const line = (left: number, width: number, top = 100) => ({ left, width, top, height: 20 })
// The "…" ends the label in the direction of its own text (Hebrew in an English book).
const isolated = (text: string) => `\u2068${text}\u2069`
const measure = (text: string) => [...text].length * 10

describe('a label is over its text, inside the page of that text', () => {
  it.each([
    ['the first page', 200, { left: 28, right: 372 }],
    ['its last letter', 371, { left: 28, right: 372 }],
    ['the next page', 430, { left: 428, right: 772 }],
    ['a page before, in a right-to-left book', -100, { left: -372, right: -28 }],
  ])('columnsOf_%s_TheColumnOfThatPage', (_name, x, column) => {
    expect(phone.at(x)).toEqual(column)
  })

  it('columnsOf_TwoColumnsOnAScreen_EachIsItsOwn', () => {
    const wide = columnsOf({ columnWidth: '430px', columnGap: '60px', paddingLeft: '30px', paddingRight: '30px' }, { left: 0, width: 1000 })
    expect([wide.at(400), wide.at(600)]).toEqual([{ left: 30, right: 470 }, { left: 530, right: 970 }])
  })

  it('columnsOf_ScrolledMode_AllOfTheWidth', () => {
    const scrolled = columnsOf({ columnWidth: 'auto', columnGap: 'normal', paddingLeft: '20px', paddingRight: '20px' }, { left: 0, width: 400 })
    expect(scrolled.at(390)).toEqual({ left: 20, right: 380 })
  })

  it('fitLabel_RoomOnBothSides_OverTheMiddleOfTheWord', () => {
    expect(fitLabel('garden', 200, phone.at(200), measure)).toEqual({ text: 'garden', x: 200 })
  })

  it.each([['right', 365, 342], ['left', 35, 58]])('fitLabel_AWordAtThe%sEdge_MovedIntoThePage', (_edge, word, x) => {
    expect(fitLabel('garden', word, phone.at(word), measure)).toEqual({ text: 'garden', x })
  })

  it('fitLabel_WiderThanTheRoom_ShortenedWhileHalfOfItShows', () => {
    expect(fitLabel('abcdefghij', 50, { left: 0, right: 60 }, measure)).toEqual({ text: isolated('abcde…'), x: 30 })
    expect(fitLabel('abcdefghij', 50, { left: 0, right: 59 }, measure)).toBeNull()
  })

  it('fitLabel_FewerThanFourLettersWouldShow_NoLabel', () => {
    expect(fitLabel('abcdef', 20, { left: 0, right: 50 }, measure)).toEqual({ text: isolated('abcd…'), x: 25 })
    expect(fitLabel('abcdef', 20, { left: 0, right: 45 }, measure)).toBeNull()
  })

  it('fitLabel_ALetterWithAMark_NotCutInTwo', () => {
    const label = fitLabel('e\u0301'.repeat(8), 50, { left: 0, right: 90 }, measure)!
    expect(label.text).toBe(isolated('e\u0301'.repeat(4) + '…'))
  })

  it('longestLine_APhraseOnTwoLines_TheLongerPart', () => {
    expect(longestLine([line(340, 30), line(28, 90, 130)], phone)).toMatchObject({ left: 28, right: 118, top: 130 })
    expect(longestLine([line(280, 90), line(28, 30, 130)], phone)).toMatchObject({ left: 280, right: 370, top: 100 })
  })

  it('longestLine_APhraseWithInlineTags_OneLine', () => {
    expect(longestLine([line(100, 40), line(140, 50), line(28, 60, 130)], phone)).toMatchObject({ left: 100, right: 190 })
  })

  it('longestLine_APhraseAcrossTwoPages_ThePartOnOnePage', () => {
    expect(longestLine([line(340, 30), line(428, 90)], phone)).toMatchObject({ left: 428, right: 518, room: { left: 428, right: 772 } })
  })

  it('longestLine_NoBox_NoLabel', () => {
    expect(longestLine([], phone)).toBeNull()
  })
})
