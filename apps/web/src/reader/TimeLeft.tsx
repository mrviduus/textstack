import { placeTimeLeftLabel, timeLeftAt } from '@textstack/shared'
import { useFetchedReadingPace } from '../hooks/useReadingPace'
import { useTranslation } from '../hooks/useTranslation'

/** What the V2 reader's bottom bar needs of a `relocate` (through `readRelocate`) for the time left. */
export interface TimePlace { fraction: number | null; sectionEnd: number | null; words: number | null }

/** The book's percent as the bottom bar shows it: a dash when the page gave no fraction. */
export const percentText = (fraction: number | null) => (fraction == null ? '—' : `${Math.round(fraction * 100)}%`)

/**
 * Time left in the chapter and the book (#1262), from the reader's pace (fetched here: the page has no network).
 * Nothing until the pace call has answered, and for a book the page has no word estimate of (CBZ, PDF).
 */
export function TimeLeft({ fraction, sectionEnd, words, book = 'line' }: TimePlace & { book?: 'line' | 'tooltip' | 'none' }) {
  const { t } = useTranslation()
  const wpm = useFetchedReadingPace()
  const left = timeLeftAt({ fraction, sectionEnd, totalWords: words, wpm })
  const full = placeTimeLeftLabel(left, t)
  const chapter = left?.chapterMinutes == null ? null : placeTimeLeftLabel(left, t, true)
  // The book's time: in the line (a touch screen), in the tooltip (a mouse), or not at all (the phone's small bar).
  const shown = book === 'line' ? full : book === 'tooltip' ? chapter ?? full : chapter
  const title = book === 'tooltip' && chapter ? full ?? undefined : undefined
  return shown ? <span className="reader-footer__counter v2-reader__time-left" data-testid="v2-time-left" title={title}>{shown}</span> : null
}
