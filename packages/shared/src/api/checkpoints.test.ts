import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { initApi } from './client'
import { listCheckpoints } from './sync'

const row = (id: string) => ({
  id, bookId: 'b1', chapterKey: null, topic: `topic ${id}`, readerThoughts: ['a thought'], assistantSuggestions: [],
  conclusions: [], openQuestions: [], language: 'en', createdAt: '2026-12-07T00:00:00Z',
})
const answer = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })

describe('listCheckpoints', () => {
  beforeEach(() => {
    initApi({ baseUrl: 'http://api', getAccessToken: async () => null, onUnauthorized: async () => null, credentials: 'include' })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('a reader sees every checkpoint of a book, newest first, from all the pages', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(answer({ items: [row('c1'), row('c2')], cursor: 'next', hasMore: true }))
      .mockResolvedValueOnce(answer({ items: [row('c3')], cursor: null, hasMore: false }))
    vi.stubGlobal('fetch', fetchMock)

    const rows = await listCheckpoints('b1')

    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/me\/v2\/books\/b1\/checkpoints$/)
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/me\/v2\/books\/b1\/checkpoints\?cursor=next$/)
    expect(rows.map(r => r.id)).toEqual(['c3', 'c2', 'c1'])
  })
})
