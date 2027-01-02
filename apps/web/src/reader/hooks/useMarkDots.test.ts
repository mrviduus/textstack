import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { BookWord } from '@textstack/shared'
import type { HighlightItem } from '../../../../../packages/reader/src/highlights.mjs'
import { useMarkDots } from './useMarkDots'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const W = '33333333-3333-4333-8333-333333333333'
const highlight = (id: string): HighlightItem => ({ id, cfi: 'epubcfi(/6/4!/4/2)', color: 'green', text: 'by the pond', at: 1 })
const word = (id: string): BookWord => ({ id, word: 'pond', translation: null, definition: null, sentence: 'By the pond.', contextualTranslation: null, chapterKey: 'toc-1', chapterKeys: ['toc-1'], retired: false })

interface Props { book: string | null; highlights: HighlightItem[]; words: BookWord[] | null; busy: boolean }
function setup(first: Partial<Props> = {}) {
  const ask = vi.fn<(request: string, asks: object[], shown: boolean) => void>()
  const kept = new Set<string>()
  const view = renderHook((p: Props) => useMarkDots({ ...p, ask, kept: (id) => kept.has(id) }), { initialProps: { book: 'aa', highlights: [], words: [], busy: false, ...first } })
  let props: Props = { book: 'aa', highlights: [], words: [], busy: false, ...first }
  const ids = (n: number) => ask.mock.calls[n][1].map((a) => (a as { id: string }).id)
  return {
    ask, kept, ids, hook: () => view.result.current,
    give: (p: Partial<Props>) => view.rerender((props = { ...props, ...p })),
    answer: (n: number, at: { x: number; y: number } | null = { x: 10, y: 20 }, found = ids(n)) => act(() => view.result.current.take({
      type: 'mark-places', key: 'aa', request: ask.mock.calls[n][0], places: found.map((id) => ({ id, fraction: 0.5, index: 1, cfi: 'epubcfi(/6/4!/4/2)', chapter: 'The Pond', at })),
    })),
  }
}

describe('useMarkDots', () => {
  it('theMarksOfAnOpenedBook_Appear_NoJump', () => {
    const t = setup({ highlights: [highlight(A)], words: [word(W)] })
    expect(t.ask).toHaveBeenCalledTimes(1)
    expect(t.ask.mock.calls[0][2]).toBe(false)
    t.answer(0)
    expect(t.hook().dots.map((d) => d.id)).toEqual([A, W])
    expect(t.hook().jumps).toEqual([])
  })

  it('aNewHighlight_JumpsOnlyWhenItIsSaved', () => {
    const t = setup()
    act(() => t.hook().made(A))
    t.give({ highlights: [highlight(A)] })
    expect(t.ask).not.toHaveBeenCalled()
    t.kept.add(A)
    act(() => t.hook().saved())
    expect(t.ask.mock.calls[0][2]).toBe(true)
    t.answer(0)
    expect(t.hook().jumps).toHaveLength(1)
    // On its way: not on the bar yet.
    expect(t.hook().dots).toEqual([])
    act(() => t.hook().land(A))
    expect(t.hook().dots.map((d) => d.id)).toEqual([A])
    expect(t.hook().landed).toBe(A)
  })

  it('aWordSaved_TheFirstOneToo_JumpsWhenItsCardIsClosed', () => {
    const t = setup({ words: [] })
    act(() => t.hook().made(W))
    t.give({ words: [word(W)], busy: true })
    expect(t.ask).not.toHaveBeenCalled()
    t.give({ busy: false })
    t.answer(0)
    expect(t.hook().jumps).toHaveLength(1)
  })

  it('aWordFromAnotherDevice_OnlyAppears', () => {
    const t = setup({ words: [] })
    t.give({ words: [word(W)] })
    expect(t.ask.mock.calls[0][2]).toBe(false)
    t.answer(0)
    expect(t.hook().jumps).toEqual([])
    expect(t.hook().line.round).toBe(0)
    expect(t.hook().dots).toHaveLength(1)
  })

  it('thePageTurnedBeforeTheJump_TheDotOnlyAppears', () => {
    const t = setup()
    act(() => t.hook().made(W))
    t.give({ words: [word(W)] })
    t.answer(0, null)
    expect(t.hook().jumps).toEqual([])
    expect(t.hook().dots).toHaveLength(1)
  })

  it('reducedMotion_TheDotOnlyAppears', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const t = setup()
    act(() => t.hook().made(W))
    t.give({ words: [word(W)] })
    t.answer(0)
    vi.unstubAllGlobals()
    expect(t.hook().jumps).toEqual([])
    expect(t.hook().dots).toHaveLength(1)
  })

  it('aWordThatThePageCannotPlace_NoDot_NoLine_NotAskedAgain', () => {
    const t = setup()
    act(() => t.hook().made(W))
    t.give({ words: [word(W)] })
    t.answer(0, null, [])
    t.give({ busy: true })
    t.give({ busy: false })
    expect(t.hook().dots).toEqual([])
    expect(t.hook().line.round).toBe(0)
    expect(t.ask).toHaveBeenCalledTimes(1)
  })

  it('aMarkDeleted_ItsDotGoes_AnotherBook_NoneOfTheLastOne', () => {
    const t = setup({ highlights: [highlight(A), highlight(B)] })
    t.answer(0)
    t.give({ highlights: [highlight(B)] })
    expect(t.hook().dots.map((d) => d.id)).toEqual([B])
    t.give({ book: 'bb', highlights: [] })
    expect(t.hook().dots).toEqual([])
  })
})
