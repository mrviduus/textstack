import { chapterMap, insightChapterLabel, type BookInsight, type Checkpoint, type MapChapter } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { InsightItem } from './BookInsightsSection'
import { CheckpointItem } from './BookCheckpointsSection'

interface Props {
  /** The file's TOC (the book page's `chapters` with their level and start). */
  toc: MapChapter[]
  at: number | null
  frontier: number | null
  finished: boolean
  insights: BookInsight[]
  checkpoints: Checkpoint[]
}

/**
 * #1907: the book page as a map of the book. Each chapter (sub-chapters grouped under it) says if it is read or
 * where the reader is, and if it was discussed; its insights and checkpoints fold under it. What is about the whole
 * book, or names a chapter this file does not have, is in "Whole book" at the end.
 */
export function BookChapters({ toc, at, frontier, finished, insights, checkpoints }: Props) {
  const { t } = useTranslation()
  const { chapters, wholeBook } = chapterMap({ toc, at, frontier, finished, insights, checkpoints })
  const titleOf = new Map(toc.map(e => [e.key, e.title]))
  /** `key`: the chapter they are under; an insight about another one (a sub-chapter, or a chapter this file does not
   * have, in the whole book) names it. */
  const items = (i: BookInsight[], c: Checkpoint[], key: string | null) => (
    <ol className="book-insights__list book-map__items">
      {i.map(x => <InsightItem key={x.id} insight={x} scope={x.chapterSlug !== key ? insightChapterLabel(x) ?? undefined : undefined} />)}
      {c.map(x => (
        <li key={x.id} className="book-map__checkpoint">
          <CheckpointItem checkpoint={x} scope={x.chapterKey !== key ? titleOf.get(x.chapterKey ?? '') : undefined} />
        </li>
      ))}
    </ol>
  )

  return (
    <section className="book-insights book-map" aria-labelledby="book-chapters-title">
      <h2 className="book-insights__title" id="book-chapters-title">{t('library.bookChapters.title')}</h2>
      <ol className="book-map__list">
        {chapters.map(c => {
          const discussed = c.insights.length + c.checkpoints.length > 0
          const head = (
            <>
              <span className={`book-map__mark book-map__mark--${c.mark}`} aria-hidden="true" />
              <span className="book-map__title">{c.title}</span>
              {/* The mark in words: what a screen reader says, and on the reader's place, what everyone sees. */}
              {c.mark === 'here'
                ? <span className="book-map__here">{t('library.bookChapters.here')}</span>
                : <span className="book-map__sr">{t(c.mark === 'read' ? 'library.bookChapters.read' : 'library.bookChapters.unread')}</span>}
              {discussed && <span className="book-map__discussed">{t('library.bookChapters.discussed')}</span>}
            </>
          )
          return (
            <li key={c.key} className="book-map__item" data-mark={c.mark}>
              {discussed ? (
                <details>
                  <summary className="book-map__row">{head}</summary>
                  {items(c.insights, c.checkpoints, c.key)}
                </details>
              ) : (
                <div className="book-map__row">{head}</div>
              )}
            </li>
          )
        })}
      </ol>
      {wholeBook.insights.length + wholeBook.checkpoints.length > 0 && (
        <div className="book-map__whole">
          <h3 className="book-insights__scope">{t('library.bookChapters.wholeBook')}</h3>
          {items(wholeBook.insights, wholeBook.checkpoints, null)}
        </div>
      )}
    </section>
  )
}
