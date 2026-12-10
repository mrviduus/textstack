import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  user: { id: 'u1', isGuest: false } as { id: string; isGuest: boolean } | null,
  suggestReaders: vi.fn(),
  suggestCatalog: vi.fn(),
}))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: state.user }) }))
vi.mock('@textstack/shared', async (original) => ({
  ...(await original<object>()),
  searchApi: { suggestReaders: state.suggestReaders, suggestCatalog: state.suggestCatalog },
}))

import { SUGGEST_DELAY_MS, useSuggest } from './useSuggest'

const dune = { title: 'Dune', author: null, readers: 2, friends: 1 }
const work = { workKey: 'OL1W', title: 'Dune', author: 'Frank Herbert', coverId: null, firstPublishYear: 1965 }

async function typed(words: string) {
  const hook = renderHook(({ w }) => useSuggest(w), { initialProps: { w: words } })
  await act(async () => { await vi.advanceTimersByTimeAsync(SUGGEST_DELAY_MS) })
  return hook
}

describe('Suggestions while the reader types (#1876)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    state.user = { id: 'u1', isGuest: false }
    state.suggestReaders.mockReset().mockResolvedValue([dune])
    state.suggestCatalog.mockReset().mockResolvedValue([work])
  })
  afterEach(() => vi.useRealTimers())

  it('an account types three letters: both groups, after the pause', async () => {
    const { result } = await typed('dun')
    expect(state.suggestReaders).toHaveBeenCalledWith('dun', expect.any(AbortSignal))
    expect(result.current).toEqual({ readers: [dune], catalog: [work] })
  })

  it('two letters: the readers only, no Open Library call', async () => {
    const { result } = await typed('du')
    expect(state.suggestCatalog).not.toHaveBeenCalled()
    expect(result.current).toEqual({ readers: [dune], catalog: null })
  })

  it('a guest: Open Library only', async () => {
    state.user = { id: 'g1', isGuest: true }
    const { result } = await typed('dune')
    expect(state.suggestReaders).not.toHaveBeenCalled()
    expect(result.current.catalog).toEqual([work])
  })

  it('no session: nothing is asked', async () => {
    state.user = null
    const { result } = await typed('dune')
    expect(state.suggestReaders).not.toHaveBeenCalled()
    expect(state.suggestCatalog).not.toHaveBeenCalled()
    expect(result.current).toEqual({ readers: null, catalog: null })
  })

  it('the field is cleared: the groups go at once, with no pause', async () => {
    const hook = await typed('dune')
    expect(hook.result.current.readers).toEqual([dune])
    hook.rerender({ w: '' })
    expect(hook.result.current).toEqual({ readers: null, catalog: null })
  })

  it('a new word before the answer: the old requests are cancelled', async () => {
    const hook = await typed('dun')
    const first = state.suggestReaders.mock.calls[0][1] as AbortSignal
    hook.rerender({ w: 'dune' })
    await act(async () => { await vi.advanceTimersByTimeAsync(SUGGEST_DELAY_MS) })
    expect(first.aborted).toBe(true)
    expect(state.suggestReaders).toHaveBeenLastCalledWith('dune', expect.any(AbortSignal))
  })
})
