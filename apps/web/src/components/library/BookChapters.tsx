import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  bookHighlights, chapterMap, insightChapterLabel, plural, syncApi,
  type Annotation, type BookHighlight, type BookInsight, type Checkpoint, type MapChapter,
} from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { COLOR_MAP } from '../../reader/decorationColors'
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
  highlights: BookHighlight[]
  /** `/:lang/library/my/:id`: a highlight opens the reader at it. */
  readerBase: string
}

/**
 * #1913: the book's highlights in this file version, as the server has them; none while they load, or when the pull
 * fails (offline). ponytail: the whole annotations feed for one book; a per-book query if a large account makes it slow.
 */
export function useBookHighlights(target: { bookId: string; fileId: string } | null): BookHighlight[] {
  const [list, setList] = useState<BookHighlight[]>([])
  const key = target ? `${target.bookId}/${target.fileId}` : null
  useEffect(() => {
    setList([])
    if (!target) return
    let cancelled = false
    syncApi.pullAll<Annotation>('annotations')
      .then(({ items }) => { if (!cancelled) setList(bookHighlights(items, target.bookId, target.fileId)) })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the ids, not the object
  }, [key])
  return list
}

/**
 * #1907: the book page as a map of the book. Each chapter (sub-chapters grouped under it) says if it is read or
 * where the reader is, if it was discussed, and how many highlights it has (#1913); its highlights, insights and
 * checkpoints fold under it. What is about the whole
 * book, or names a chapter this file does not have, is in "Whole book" at the end.
 */
export function BookChapters({ toc, at, frontier, finished, insights, checkpoints, highlights, readerBase }: Props) {
  const { t } = useTranslation()
  const { chapters, wholeBook } = chapterMap({ toc, at, frontier, finished, insights, checkpoints, highlights })
  const titleOf = new Map(toc.map(e => [e.key, e.title]))
  /** `key`: the chapter they are under; an insight about another one (a sub-chapter, or a chapter this file does not
   * have, in the whole book) names it. */
  const items = (i: BookInsight[], c: Checkpoint[], h: BookHighlight[], key: string | null) => (
    <ol className="book-insights__list book-map__items">
      {/* #1913: each opens the reader at it. The book's words and the reader's note: React text only. */}
      {h.map(x => (
        <li key={x.id} className="book-map__highlight">
          <Link to={`${readerBase}/read?highlight=${x.id}`} className="book-map__highlight-link">
            <span className="book-map__swatch" style={{ backgroundColor: COLOR_MAP[x.color as keyof typeof COLOR_MAP] ?? COLOR_MAP.yellow }} aria-hidden="true" />
            <span className="book-map__highlight-body">
              <span className="book-map__highlight-text">{x.text}</span>
              {x.note && <span className="book-map__highlight-note">{x.note}</span>}
            </span>
          </Link>
        </li>
      ))}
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
        {chapters.map((c, i) => {
          // #1926: a part's title over its first chapter (a book of parts; the book's own title unwrapped); a line after
          // a part's last chapter when chapters of no part follow (an epilogue is not in the last part).
          const before = chapters[i - 1]?.part?.key ?? null
          const partHead = (c.part?.key ?? null) !== before
            ? (
              <li key={`part-${c.key}`} role="presentation" className={c.part ? 'book-map__part' : 'book-map__part-end'}>
                {c.part && <h3 className="book-map__part-title">{c.part.title}</h3>}
              </li>
            )
            : null
          const discussed = c.insights.length + c.checkpoints.length > 0
          const open = discussed || c.highlights.length > 0
          const head = (
            <>
              <span className={`book-map__mark book-map__mark--${c.mark}`} aria-hidden="true" />
              {/* #1923: the title opens the reader at the chapter; the rest of the row opens its items. A chapter of a
                  book with no contents (`section-<n>`) is no entry of the reader's: plain text. */}
              {c.key.startsWith('toc-')
                ? <Link className="book-map__title book-map__title-link" to={`${readerBase}/read?chapter=${c.key}`}>{c.title}</Link>
                : <span className="book-map__title">{c.title}</span>}
              {/* The mark in words: what a screen reader says, and on the reader's place, what everyone sees. */}
              {c.mark === 'here'
                ? <span className="book-map__here">{t('library.bookChapters.here')}</span>
                : <span className="book-map__sr">{t(c.mark === 'read' ? 'library.bookChapters.read' : 'library.bookChapters.unread')}</span>}
              {c.highlights.length > 0 && <span className="book-map__count">{plural(c.highlights.length, t('library.bookChapters.highlight'), t('library.bookChapters.highlights'))}</span>}
              {discussed && <span className="book-map__discussed">{t('library.bookChapters.discussed')}</span>}
            </>
          )
          return [partHead,
            <li key={c.key} className="book-map__item" data-mark={c.mark}>
              {open ? (
                <details>
                  <summary className="book-map__row">{head}</summary>
                  {items(c.insights, c.checkpoints, c.highlights, c.key)}
                </details>
              ) : (
                <div className="book-map__row">{head}</div>
              )}
            </li>,
          ]
        })}
      </ol>
      {wholeBook.insights.length + wholeBook.checkpoints.length + wholeBook.highlights.length > 0 && (
        <div className="book-map__whole">
          <h3 className="book-insights__scope">{t('library.bookChapters.wholeBook')}</h3>
          {items(wholeBook.insights, wholeBook.checkpoints, wholeBook.highlights, null)}
        </div>
      )}
    </section>
  )
}
