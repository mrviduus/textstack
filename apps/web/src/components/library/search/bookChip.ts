import { FINISHED_THRESHOLD } from '@textstack/shared'
import type { UserBook } from '../../../api/userBooks'

/**
 * The chip of a book in the results: the same rules as the status tabs (shared `matchesStatus`). A book that is
 * not ready gets none: its row says why.
 */
export function bookChip(book: UserBook, t: (key: string) => string): string | undefined {
  if (book.status !== 'Ready') return undefined
  const p = book.progressPercent ?? 0
  if (book.completedAt || p >= FINISHED_THRESHOLD) return t('library.status.finished')
  if (p > 0) return `${t('library.status.reading')} ${Math.round(p * 100)}%`
  return t('library.status.notStarted')
}
