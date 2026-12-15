import { describe, it, expect } from 'vitest'
import { mainTextEnd, showsFinishBook } from './finishBook.mjs'
import { readRelocate } from './chrome.mjs'

describe('showsFinishBook (#1266)', () => {
  it('showsFinishBook_EndOnScreenInATextBookOrPdf_Shows', () => {
    for (const format of ['epub', 'mobi', 'fb2', 'pdf']) expect(showsFinishBook({ atEnd: true, format })).toBe(true)
  })

  it('showsFinishBook_NotAtTheEnd_Hidden', () => {
    expect(showsFinishBook({ atEnd: false, format: 'epub' })).toBe(false)
  })

  it('showsFinishBook_Cbz_Shown_ItsStateIsAPageNamePosition', () => {
    expect(showsFinishBook({ atEnd: true, format: 'cbz' })).toBe(true)
  })

  it('showsFinishBook_FormatNotKnown_Hidden', () => {
    for (const format of [null, undefined, '']) expect(showsFinishBook({ atEnd: true, format })).toBe(false)
  })

  it('showsFinishBook_AtEndNotExactlyTrue_Hidden', () => {
    expect(showsFinishBook({ atEnd: 1 as unknown as boolean, format: 'epub' })).toBe(false)
  })

  it('showsFinishBook_FromARelocate_FollowsThePagesAtEndOnly', () => {
    const at = (m: object) => showsFinishBook({ atEnd: readRelocate({ type: 'relocate', ...m })!.atEnd, format: 'epub' })
    expect(at({ fraction: 0.4, atEnd: true })).toBe(true)
    // The fraction is the top of the screen in scrolled flow and a spread's first page: never the test.
    expect(at({ fraction: 1, index: 9, sections: 10 })).toBe(false)
    expect(at({ fraction: 1, atEnd: 'true' })).toBe(false)
  })
})

describe('mainTextEnd: the book is finished at the end of its main text, as on a Kindle', () => {
  const sections = (n: number) => Array.from({ length: n }, () => ({ linear: 'yes' }))
  const at = (sec: number, top = true) => ({ sec, top })
  const entry = (title: string, sec: number, depth = 0) => ({ title, depth, place: at(sec) })

  it('mainTextEnd_TheContentsEndWithAnAfterwordAndAnIndex_TheLastChapterEnds', () => {
    const toc = [entry('Foreword', 0), entry('Chapter 1. Proximity', 1), entry('Chapter 13. Stock Exchange', 2), entry('AFTERWORD', 3), entry('Index', 4)]
    expect(mainTextEnd({ sections: sections(5), toc })).toBe(2)
  })

  it('mainTextEnd_NoBackMatter_TheLastLinearSection', () => {
    const s = [...sections(4), { linear: 'no' }]
    expect(mainTextEnd({ sections: s, toc: [entry('One', 0), entry('Two', 2)] })).toBe(3)
    expect(mainTextEnd({ sections: s })).toBe(3)
  })

  it('mainTextEnd_BackMatterStartsInsideAFile_ThatFileStillHasMainText', () => {
    const toc = [entry('One', 0), { title: 'Notes', depth: 0, place: at(1, false) }]
    expect(mainTextEnd({ sections: sections(2), toc })).toBe(1)
  })

  it('mainTextEnd_ABackMatterLandmark_EndsTheMainText', () => {
    expect(mainTextEnd({ sections: sections(6), toc: [entry('One', 0)], landmarks: [{ type: ['backmatter'], place: at(4) }] })).toBe(3)
    // A landmark of another type changes nothing.
    expect(mainTextEnd({ sections: sections(6), landmarks: [{ type: ['bodymatter'], place: at(1) }] })).toBe(5)
  })

  it('mainTextEnd_ALandmarkBeforeTheLastChapter_Ignored', () => {
    const toc = [entry('One', 1), entry('Two', 3)]
    expect(mainTextEnd({ sections: sections(5), toc, landmarks: [{ type: ['index'], place: at(2) }] })).toBe(4)
  })

  it('mainTextEnd_TheLastChaptersPlaceUnknown_AnEarlierChapterStillGuards', async () => {
    const toc = [entry('One', 1), entry('Two', 5), { title: 'Three', depth: 0, place: null }]
    expect(mainTextEnd({ sections: sections(8), toc, landmarks: [{ type: ['notes'], place: at(3) }] })).toBe(7)
  })

  it('mainTextEnd_SubEntriesOfTheIndex_DoNotHideIt', () => {
    const toc = [entry('One', 0), entry('Index', 2), entry('A', 2, 1), entry('B', 3, 1)]
    expect(mainTextEnd({ sections: sections(4), toc })).toBe(1)
  })

  it('mainTextEnd_OnlyServiceTitles_TheLastLinearSection', () => {
    expect(mainTextEnd({ sections: sections(3), toc: [entry('Cover', 0), entry('Contents', 1)] })).toBe(2)
  })

  it('mainTextEnd_ANonLinearSectionBeforeTheBackMatter_Skipped', () => {
    const s = [{ linear: 'yes' }, { linear: 'yes' }, { linear: 'no' }, { linear: 'yes' }]
    expect(mainTextEnd({ sections: s, toc: [entry('One', 0), entry('Index', 3)] })).toBe(1)
  })
})
