import { chapterMap, insightChapterLabel, type BookInsight, type Checkpoint, type MapChapter } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { InsightItem } from './BookInsightsSection'
import { CheckpointItem } from './BookCheckpointsSection'

/**
 * #1954: the Notes tab of the book page. The notes about the whole book first, then one group for each chapter that
 * has notes, in the order of the book. Each record keeps its own fields and date, and says where it came from: the
 * assistant (an insight), the reader (an insight the reader wrote, #1959) or a discussion (a checkpoint).
 * With no Contents (`toc` empty), one list: each record names its chapter.
 */
export function BookNotes({ toc, insights, checkpoints }: { toc: MapChapter[]; insights: BookInsight[]; checkpoints: Checkpoint[] }) {
  const { t } = useTranslation()
  if (insights.length + checkpoints.length === 0) return <p className="book-tabs__empty">{t('library.bookTabs.noNotes')}</p>
  const { chapters, wholeBook } = chapterMap({ toc, at: null, frontier: null, finished: false, insights, checkpoints })
  const titleOf = new Map(toc.map((e) => [e.key, e.title]))
  const source = (i: BookInsight) => t(i.source === 'reader' ? 'library.notes.yours' : 'library.notes.assistant')
  /** `key`: the group's chapter; a record about another one (a sub-chapter) names it. */
  const items = (ins: BookInsight[], cps: Checkpoint[], key: string | null) => (
    <ol className="book-insights__list">
      {ins.map((x) => (
        <InsightItem key={x.id} insight={x} source={source(x)}
          scope={x.chapterSlug && x.chapterSlug !== key ? insightChapterLabel(x) ?? undefined : undefined} />
      ))}
      {cps.map((x) => (
        <li key={x.id} className="book-map__checkpoint">
          <CheckpointItem checkpoint={x} source={t('library.notes.discussion')}
            scope={x.chapterKey && x.chapterKey !== key ? titleOf.get(x.chapterKey) : undefined} />
        </li>
      ))}
    </ol>
  )
  // No Contents: one list, with no "whole book" heading over the notes of a chapter.
  if (toc.length === 0) return <div className="book-notes">{items(wholeBook.insights, wholeBook.checkpoints, null)}</div>
  return (
    <div className="book-notes">
      {wholeBook.insights.length + wholeBook.checkpoints.length > 0 && (
        <section className="book-notes__group" aria-labelledby="book-notes-whole">
          <h2 id="book-notes-whole" className="book-notes__title">{t('library.notes.wholeBook')}</h2>
          {items(wholeBook.insights, wholeBook.checkpoints, null)}
        </section>
      )}
      {chapters.filter((c) => c.insights.length + c.checkpoints.length > 0).map((c) => (
        <section key={c.key} className="book-notes__group" aria-labelledby={`book-notes-${c.key}`}>
          <h2 id={`book-notes-${c.key}`} className="book-notes__title">{c.title}</h2>
          {items(c.insights, c.checkpoints, c.key)}
        </section>
      ))}
    </div>
  )
}
