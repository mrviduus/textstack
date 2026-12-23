import { rekeyPendingSessions, type MergeMap, type PendingSession } from '@textstack/shared'
import { listPendingVocabWords, deletePendingVocabWord, addPendingVocabWord } from './offlineDb'

export type { MergeMap } from '@textstack/shared'

const SESSIONS_KEY = 'reading.pendingSessions'

/**
 * PDD "Guest → account merge": re-key what this browser holds under the guest's ids before the
 * first V2 pull — queued vocabulary saves (their card) and queued sessions (their book). The in-memory
 * V2 cache is reset by the caller. Best effort: storage that is unavailable keeps its old ids, and their
 * writes are then refused and dropped.
 */
export async function applyMergeMap(map: MergeMap): Promise<void> {
  const books = map.books ?? {}
  const words = map.words ?? {}

  for (const p of await listPendingVocabWords().catch(() => [])) {
    const to = words[p.wordId ?? p.id]
    if (!to) continue
    // The id stays (it is the save's operationId); only the card it lands on changes.
    await deletePendingVocabWord(p.id).catch(() => {})
    await addPendingVocabWord({ ...p, wordId: to }).catch(() => {})
  }

  try {
    const sessions = rekeyPendingSessions(JSON.parse(localStorage.getItem(SESSIONS_KEY) || '[]') as PendingSession[], books)
    if (sessions) localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions))
  } catch {
    // localStorage unavailable
  }
}
