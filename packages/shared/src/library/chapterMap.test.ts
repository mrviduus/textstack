import { describe, expect, it } from 'vitest'
import { chapterMap, type MapChapter } from './chapterMap'

const TOC: MapChapter[] = [
  { key: 'toc-0', title: 'One', depth: 0, fraction: 0 },
  { key: 'toc-1', title: 'One, part A', depth: 1, fraction: 0.1 },
  { key: 'toc-2', title: 'Two', depth: 0, fraction: 0.4 },
  { key: 'toc-3', title: 'Three', depth: 0, fraction: 0.7 },
]
const map = (o: Partial<Parameters<typeof chapterMap>[0]> = {}) =>
  chapterMap({ toc: TOC, at: null, frontier: null, finished: false, insights: [], checkpoints: [], ...o })

describe('chapterMap: the book page as a map of the book (#1907)', () => {
  it('chapterMap_SubEntries_GroupedUnderTheirChapter', () => {
    expect(map().chapters.map((c) => c.title)).toEqual(['One', 'Two', 'Three'])
  })

  it('chapterMap_ReaderInChapterTwo_OneReadTwoHereThreeUnread', () => {
    expect(map({ at: 0.5, frontier: 0.5 }).chapters.map((c) => c.mark)).toEqual(['read', 'here', 'unread'])
  })

  it('chapterMap_ReaderWentBackToChapterOne_TwoStillRead', () => {
    expect(map({ at: 0.2, frontier: 0.75 }).chapters.map((c) => c.mark)).toEqual(['here', 'read', 'unread'])
  })

  it('chapterMap_FinishedBook_EveryChapterRead', () => {
    expect(map({ at: 0.9, finished: true }).chapters.map((c) => c.mark)).toEqual(['read', 'read', 'read'])
  })

  it('chapterMap_ReaderOnTheCoverBeforeChapterOne_AtChapterOne', () => {
    const toc = TOC.map((e) => ({ ...e, fraction: e.key === 'toc-0' ? 0.03 : e.fraction }))
    expect(map({ toc, at: 0.01, frontier: 0.01 }).chapters.map((c) => c.mark)).toEqual(['here', 'unread', 'unread'])
  })

  it('chapterMap_ThreeChaptersInOneFile_TheFirstIsHere_NoneRead', () => {
    const toc = [0, 0.1, 0.1, 0.1, 0.6].map((fraction, i) => ({ key: `toc-${i}`, title: `C${i}`, depth: 0, fraction }))
    expect(map({ toc, at: 0.12, frontier: 0.12 }).chapters.map((c) => c.mark)).toEqual(['read', 'here', 'unread', 'unread', 'unread'])
  })

  it('chapterMap_JustBeforeTheNextChapter_StillHere', () => {
    expect(map({ at: 0.39995, frontier: 0.39995 }).chapters.map((c) => c.mark)).toEqual(['here', 'unread', 'unread'])
  })

  it('chapterMap_NeverOpened_AllUnread', () => {
    expect(map().chapters.map((c) => c.mark)).toEqual(['unread', 'unread', 'unread'])
  })

  it('chapterMap_InsightsAndCheckpoints_UnderTheirChapter_OthersToTheWholeBook', () => {
    const m = map({
      insights: [{ chapterSlug: 'toc-2' }, { chapterSlug: null }, { chapterSlug: 'toc-1' }],
      checkpoints: [{ chapterKey: 'toc-3' }, { chapterKey: 'section-9' }],
    })
    expect(m.chapters.map((c) => [c.insights.length, c.checkpoints.length])).toEqual([[1, 0], [1, 0], [0, 1]])
    expect(m.wholeBook).toEqual({ insights: [{ chapterSlug: null }], checkpoints: [{ chapterKey: 'section-9' }] })
  })

  it('chapterMap_NoToc_EverythingIsTheWholeBook', () => {
    const m = chapterMap({ toc: [], at: 0.3, frontier: 0.3, finished: false, insights: [{ chapterSlug: 'toc-0' }], checkpoints: [] })
    expect(m.chapters).toEqual([])
    expect(m.wholeBook.insights).toHaveLength(1)
  })
})
