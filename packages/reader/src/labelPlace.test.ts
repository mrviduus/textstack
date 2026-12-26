import { describe, expect, it } from 'vitest'
import { columnsOf, fitLabel, longestLine, placeLabels } from './labelPlace.mjs'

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

describe('the labels of words side by side do not touch', () => {
  const size = 8
  const wide = (text: string) => text.replace(/[\u2068\u2069]/g, '').length * 5
  const saved = (text: string, left: number, width: number, top = 100) => ({ text, size, line: longestLine([line(left, width, top)], phone)! })
  const place = (...labels: ReturnType<typeof saved>[]) =>
    placeLabels(labels, wide).map((l) => l && { text: l.text.replace(/[\u2068\u2069]/g, ''), left: l.x - wide(l.text) / 2, right: l.x + wide(l.text) / 2 })

  it('placeLabels_RoomForBoth_EachOverItsWord', () => {
    expect(place(saved('Wald', 100, 40), saved('Garten', 200, 40))).toEqual([
      { text: 'Wald', left: 110, right: 130 }, { text: 'Garten', left: 205, right: 235 },
    ])
  })

  it('placeLabels_TwoThatTouch_MoveApart', () => {
    const [a, b] = place(saved('innerhalb', 100, 20), saved('irgendein', 124, 20))
    expect([a!.text, b!.text]).toEqual(['innerhalb', 'irgendein'])
    expect(b!.left - a!.right).toBeCloseTo(4)
  })

  it('placeLabels_OneMovedAside_DoesNotTouchTheNext', () => {
    const row = place(saved('innerhalb', 100, 20), saved('irgendein', 124, 20), saved('Garten', 170, 30))
    for (let n = 1; n < row.length; n++) expect(row[n]!.left).toBeGreaterThan(row[n - 1]!.right)
  })

  it('placeLabels_ThreeInARowWithRoom_AllMoveAndNoneIsShortened', () => {
    const texts = ['innerhalb', 'irgendein', 'Verantwortung']
    const words = [[100, 20], [124, 20], [160, 30]]
    const row = place(...texts.map((text, n) => saved(text, words[n][0], words[n][1])))
    expect(row.map((l) => l?.text)).toEqual(texts)
    row.forEach((l, n) => {
      const middle = words[n][0] + words[n][1] / 2
      expect(l!.left).toBeLessThanOrEqual(middle)
      expect(l!.right).toBeGreaterThanOrEqual(middle)
      if (n) expect(l!.left - row[n - 1]!.right).toBeGreaterThanOrEqual(3.9)
    })
  })

  it('placeLabels_NoRoomToMove_ShortenedOrNotDrawn', () => {
    // The word in the middle is short, and both of its neighbours are close.
    const row = place(saved('Eichenwald', 100, 50), saved('Unabhängigkeit', 154, 10), saved('Buchenwald', 168, 50))
    expect(row[0]).toMatchObject({ text: 'Eichenwald' })
    expect(row[1]).toBeNull()
    expect(row[2]).toMatchObject({ text: 'Buchenwald' })
  })

  it('placeLabels_OneNotDrawn_ItsRoomGoesToTheOnesBesideIt', () => {
    const [short, next] = [saved('Unabhängigkeit', 28, 10), saved('Verantwortung', 42, 20)]
    expect(place(short, next)).toEqual([null, ...place(next)])
  })

  it('placeLabels_OneOverTheOther_OnAnotherLineOrPage_LeftAlone', () => {
    const [a, b, c] = [saved('innerhalb', 100, 20), saved('irgendein', 104, 20, 130), saved('Garten', 504, 20)]
    expect(place(a, b, c)).toEqual([...place(a), ...place(b), ...place(c)])
  })

  it('placeLabels_GivenOutOfOrder_TheAnswerIsInTheSameOrder', () => {
    const [a, b] = [saved('innerhalb', 100, 20), saved('irgendein', 124, 20)]
    expect(place(b, a)).toEqual(place(a, b).reverse())
  })
})
