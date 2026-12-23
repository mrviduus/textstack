import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { PendingVocabWord } from '../offlineDb'

const pending = new Map<string, PendingVocabWord>()
vi.mock('../offlineDb', () => ({
  listPendingVocabWords: async () => [...pending.values()],
  deletePendingVocabWord: async (id: string) => { pending.delete(id) },
  addPendingVocabWord: async (p: PendingVocabWord) => {
    if (pending.has(p.id)) throw new Error('exists')
    pending.set(p.id, p)
  },
}))

import { applyMergeMap } from '../mergeMap'

beforeEach(() => {
  pending.clear()
  localStorage.clear()
})

describe('applyMergeMap', () => {
  it("re-keys this browser's queued words and queued sessions to the account's ids", async () => {
    pending.set('op1', { id: 'op1', word: 'quiver' } as PendingVocabWord)
    localStorage.setItem('reading.pendingSessions', JSON.stringify([{ userBookId: 'guest-book' }, { userBookId: null, editionId: 'e1' }]))

    await applyMergeMap({ books: { 'guest-book': 'account-book' }, words: { op1: 'account-word' } })

    // The queued save keeps its id (its operationId) and lands on the account's card.
    expect(pending.get('op1')).toMatchObject({ id: 'op1', wordId: 'account-word' })
    expect(JSON.parse(localStorage.getItem('reading.pendingSessions')!)).toEqual([{ userBookId: 'account-book' }, { userBookId: null, editionId: 'e1' }])
  })

  it('touches nothing for an empty map', async () => {
    pending.set('op1', { id: 'op1', word: 'quiver' } as PendingVocabWord)
    await applyMergeMap({})
    expect([...pending.values()]).toEqual([{ id: 'op1', word: 'quiver' }])
  })
})
