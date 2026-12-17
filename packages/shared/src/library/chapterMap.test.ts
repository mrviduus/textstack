import { describe, expect, it } from 'vitest'
import { bookHighlights, chapterMap, chapterOfSection, chapterRows, type MapChapter } from './chapterMap'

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

  it('chapterMap_ReaderJumpedAheadOfTheFurthestPlace_TheChaptersSkippedNotRead', () => {
    // #1915: the reading screen's furthest place, not where a jump landed (the server's frontier is never below it).
    expect(map({ at: 0.75, frontier: 0.2 }).chapters.map((c) => c.mark)).toEqual(['unread', 'unread', 'here'])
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
    expect(m.wholeBook).toEqual({ insights: [{ chapterSlug: null }], checkpoints: [{ chapterKey: 'section-9' }], highlights: [] })
  })

  it('chapterMap_NoToc_EverythingIsTheWholeBook', () => {
    const m = chapterMap({ toc: [], at: 0.3, frontier: 0.3, finished: false, insights: [{ chapterSlug: 'toc-0' }], checkpoints: [] })
    expect(m.chapters).toEqual([])
    expect(m.wholeBook.insights).toHaveLength(1)
  })
})

describe('chapterMap: the highlights under their chapter (#1913)', () => {
  const SECTIONED: MapChapter[] = [
    { key: 'toc-0', title: 'One', depth: 0, fraction: 0, section: 1 },
    { key: 'toc-1', title: 'One, part A', depth: 1, fraction: 0.1, section: 2 },
    { key: 'toc-2', title: 'Two', depth: 0, fraction: 0.4, section: 4 },
    { key: 'toc-3', title: 'Three', depth: 0, fraction: 0.4, section: 4 },
  ]
  const h = (id: string, section: number | null, chapterKey: string | null = null) => ({ id, text: id, note: null, color: 'yellow', chapterKey, section })

  it('chapterMap_AHighlightBySpineFile_UnderItsChapter_ASubChaptersUnderItsTop', () => {
    const m = chapterMap({ toc: SECTIONED, at: null, frontier: null, finished: false, insights: [], checkpoints: [],
      highlights: [h('a', 1), h('b', 2), h('c', 5), h('d', 4)] })
    // 'c' (file 5): after Two and Three (both file 4), so in Three; 'd' (file 4): the first that starts there.
    expect(m.chapters.map((c) => c.highlights.map((x) => x.id))).toEqual([['a', 'b'], ['d'], ['c']])
  })

  it('chapterMap_AnAssistantsHighlight_ByItsChapterKey_TheCoverBeforeAnyChapter_ToTheWholeBook', () => {
    const m = chapterMap({ toc: SECTIONED, at: null, frontier: null, finished: false, insights: [], checkpoints: [],
      highlights: [h('e', null, 'toc-3'), h('f', 0), h('g', null, 'gone')] })
    expect(m.chapters.map((c) => c.highlights.map((x) => x.id))).toEqual([[], [], ['e']])
    expect(m.wholeBook.highlights.map((x) => x.id)).toEqual(['f', 'g'])
  })

  it('chapterMap_ATocFromBeforeSections_HighlightsToTheWholeBook', () => {
    const m = chapterMap({ toc: TOC, at: null, frontier: null, finished: false, insights: [], checkpoints: [], highlights: [h('a', 3)] })
    expect(m.wholeBook.highlights.map((x) => x.id)).toEqual(['a'])
  })
})

describe('bookHighlights: what the book page lists (#1913)', () => {
  const a = (over: Record<string, unknown>) => ({
    id: 'x', bookId: 'b1', fileId: 'f1', selectedText: 'words', noteText: null, color: 'green', createdAt: '2026-12-15T10:00:00Z',
    deletedAt: null, revision: 1, locator: { version: 1, scheme: 'epub-cfi', value: 'epubcfi(/6/6!/4/2)' }, ...over,
  }) as never

  it('bookHighlights_ThisFilesLiveHighlights_NoBookmarks_OldestFirst', () => {
    const list = bookHighlights([
      a({ id: 'late', createdAt: '2026-12-15T11:00:00Z' }), a({ id: 'early' }), a({ id: 'gone', deletedAt: '2026-12-15T12:00:00Z' }),
      a({ id: 'mark', color: 'bookmark' }), a({ id: 'other', fileId: 'f2' }), a({ id: 'otherBook', bookId: 'b2' }),
      a({ id: 'mcp', locator: { version: 1, scheme: 'textstack-anchor-v1', value: { chapterKey: 'toc-2', exact: 'w' } } }),
    ], 'b1', 'f1')
    expect(list.map((x) => [x.id, x.section, x.chapterKey])).toEqual([['early', 2, null], ['mcp', null, 'toc-2'], ['late', 2, null]])
  })
})

describe('chapterRows: the rows of a nested TOC (#1926)', () => {
  const e = (key: string, title: string, depth: number, fraction: number): MapChapter => ({ key, title, depth, fraction })
  const rows = (toc: MapChapter[]) => chapterRows(toc).rows.map((r) => [r.title, r.part?.title ?? null])

  it('chapterRows_BookTitleWrapsPartsOfChapters_PartsAreHeadingsChaptersRows', () => {
    // A PDF's outline: the cover, then the book's title over everything (2 top entries, 83 in all).
    const toc = [
      e('toc-0', 'Cover', 0, 0), e('toc-1', 'The Logic Of Sports Betting', 0, 0.01),
      e('toc-2', 'Introduction', 1, 0.02),
      e('toc-3', 'PART I: BETS AND BOOKS', 1, 0.05), e('toc-4', 'Sports Betting Is A Multiplayer Game', 2, 0.06), e('toc-5', 'How Odds Are Listed', 3, 0.07),
      e('toc-6', 'Break-even Percentages', 2, 0.09),
      e('toc-7', 'PART II: MARKETS', 1, 0.3), e('toc-8', 'Market Making', 2, 0.31),
    ]
    expect(rows(toc)).toEqual([
      ['Cover', null], ['Introduction', null],
      ['Sports Betting Is A Multiplayer Game', 'PART I: BETS AND BOOKS'], ['Break-even Percentages', 'PART I: BETS AND BOOKS'],
      ['Market Making', 'PART II: MARKETS'],
    ])
    const { rowOf } = chapterRows(toc)
    // A section belongs to its chapter; a part, and the unwrapped title, to their first chapter.
    expect([rowOf.get('toc-5'), rowOf.get('toc-3'), rowOf.get('toc-1')]).toEqual(['toc-4', 'toc-4', 'toc-2'])
  })

  it('chapterRows_OneChapterWithManySectionsInTheMiddle_NoWrapper', () => {
    // The wrapper is the last top entry only (after a cover): a long chapter in the middle stays a chapter.
    const toc = [e('toc-0', 'Ch1', 0, 0), e('toc-1', 'Ch2', 0, 0.2), ...Array.from({ length: 10 }, (_, i) => e(`toc-${i + 2}`, `2.${i + 1}`, 1, 0.2 + i * 0.03)), e('toc-12', 'Ch3', 0, 0.6)]
    expect(rows(toc)).toEqual([['Ch1', null], ['Ch2', null], ['Ch3', null]])
  })

  it('chapterRows_TitlesThatOnlyStartWithAPartWord_NoParts_APartInAPart_ItsChapters', () => {
    expect(rows([e('toc-0', 'Section headers', 0, 0), e('toc-1', 'h1', 1, 0.1), e('toc-2', 'Book reviews', 0, 0.5), e('toc-3', 'r1', 1, 0.6)]))
      .toEqual([['Section headers', null], ['Book reviews', null]])
    expect(rows([e('toc-0', 'Book One', 0, 0), e('toc-1', 'Part 1', 1, 0), e('toc-2', 'Chapter 1', 2, 0.1), e('toc-3', 'Part 2', 1, 0.5), e('toc-4', 'Chapter 2', 2, 0.6)]))
      .toEqual([['Chapter 1', 'Part 1'], ['Chapter 2', 'Part 2']])
  })

  it('chapterRows_ReviewCases_AnIndexIsNoWrapper_ASectionInAChapterStaysItsRow_NoFalseRomanNumber', () => {
    const chapters = Array.from({ length: 10 }, (_, i) => e(`toc-${i}`, `Chapter ${i + 1}`, 0, i * 0.08))
    const index = [e('toc-10', 'Index', 0, 0.9), ...Array.from({ length: 26 }, (_, i) => e(`toc-${11 + i}`, String.fromCharCode(65 + i), 1, 0.9 + i * 0.003))]
    expect(rows([...chapters, ...index]).length).toBe(11)
    const { rowOf } = chapterRows([e('toc-0', 'Ch1', 0, 0), e('toc-1', 'Part 2', 1, 0.1), e('toc-2', '1.1', 2, 0.2), e('toc-3', 'Ch2', 0, 0.5), e('toc-4', '2.1', 1, 0.6)])
    expect(rowOf.get('toc-1')).toBe('toc-0')
    expect(rows([e('toc-0', 'Book Mill', 0, 0), e('toc-1', 'm1', 1, 0.1), e('toc-2', 'Part Civil War', 0, 0.5), e('toc-3', 'c1', 1, 0.6)]))
      .toEqual([['Book Mill', null], ['Part Civil War', null]])
  })

  it('chapterRows_ChaptersWithSections_Unchanged', () => {
    // Each chapter holds its own sections: no one entry holds the larger half, no part by title.
    const toc = [e('toc-0', 'Chapter 1', 0, 0), e('toc-1', '1.1', 1, 0.1), e('toc-2', 'Chapter 2', 0, 0.5), e('toc-3', '2.1', 1, 0.6)]
    expect(rows(toc)).toEqual([['Chapter 1', null], ['Chapter 2', null]])
  })

  it('chapterRows_PartsOfChaptersAtTheTop_PartsAreHeadings_ACyrillicPartToo', () => {
    const toc = [e('toc-0', 'Часть первая', 0, 0), e('toc-1', 'Глава 1', 1, 0.1), e('toc-2', 'Глава 2', 1, 0.3), e('toc-3', 'Part Two', 0, 0.5), e('toc-4', 'Chapter 3', 1, 0.6)]
    expect(rows(toc)).toEqual([['Глава 1', 'Часть первая'], ['Глава 2', 'Часть первая'], ['Chapter 3', 'Part Two']])
  })

  it('chapterMap_NestedToc_MarksAndHighlightsOnTheChapterRows', () => {
    const toc = [e('toc-0', 'Walden', 0, 0), e('toc-1', 'Part 1', 1, 0), e('toc-2', 'One', 2, 0), e('toc-3', 'Two', 2, 0.5)]
    const map = chapterMap({ toc, at: 0.6, frontier: 0.6, finished: false, insights: [], checkpoints: [] })
    expect(map.chapters.map((c) => [c.title, c.mark, c.part?.title ?? null])).toEqual([['One', 'read', 'Part 1'], ['Two', 'here', 'Part 1']])
  })
})

describe('chapterOfSection', () => {
  const e = (key: string, section?: number): MapChapter => ({ key, title: key, depth: 0, fraction: 0, section })
  const toc = [e('toc-0', 0), e('toc-1', 2), e('toc-2', 4), e('toc-3', 4)]

  it('aFileWithOneChapter_ThatChapter', () => expect(chapterOfSection(toc, 2)).toBe('toc-1'))
  it('aFileWithNoChapterStart_TheChapterBeforeIt', () => expect(chapterOfSection(toc, 3)).toBe('toc-1'))
  it('aFileWithTwoChapters_NoChapter', () => expect(chapterOfSection(toc, 4)).toBeNull())
  it('aFileBeforeTheFirstChapter_NoChapter', () => expect(chapterOfSection([e('toc-0', 1)], 0)).toBeNull())
  it('noContents_NoChapter', () => expect(chapterOfSection([], 3)).toBeNull())
})
