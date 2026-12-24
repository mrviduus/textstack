import { afterEach, describe, expect, it, vi } from 'vitest'
import { initApi } from './client'
import { getCardQueue } from './questionCards'

const day = 86_400_000
const card = (id: string, dueInDays: number, retired = false) => ({
  id, question: `${id}?`, answer: `${id}.`, retiredAt: retired ? '2026-01-01T00:00:00Z' : null,
  nextReviewAt: new Date(Date.now() + dueInDays * day).toISOString(),
})
const serve = (cards: unknown[]) => {
  initApi({ baseUrl: 'http://api', getAccessToken: async () => null, onUnauthorized: async () => null, credentials: 'include' })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify(cards) }))
}

describe('getCardQueue', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reviews the due cards, the longest due first, and never a card the reader knows', async () => {
    serve([card('later', 2), card('due', -1), card('known', -5, true), card('oldest', -3)])
    const queue = await getCardQueue('b1')
    expect(queue.cards.map((c) => [c.word, c.definition, c.isNew])).toEqual([['oldest?', 'oldest.', false], ['due?', 'due.', false]])
  })

  it('with nothing due, offers the cards nearest to due', async () => {
    serve([card('far', 9), card('near', 1)])
    const queue = await getCardQueue('b1', 1)
    expect([queue.totalDue, queue.cards.map((c) => c.word)]).toEqual([0, ['near?']])
  })
})
