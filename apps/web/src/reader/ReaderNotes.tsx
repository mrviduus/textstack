import { useState } from 'react'
import { chapterMap, chapterRows, insightChapterLabel, type BookInsight, type Checkpoint, type MapChapter } from '@textstack/shared'
import type { SharedMaterials } from '@textstack/shared'
import { useTranslation } from '../hooks/useTranslation'
import { BookNotes } from '../components/library/BookNotes'
import { friendInsights } from '../components/library/FriendMaterials'
import { InsightItem } from '../components/library/InsightItem'
import { CheckpointItem } from '../components/library/CheckpointItem'
import { Drop } from '../components/Drop'

/** #1956: what the Notes tab of the Contents panel reads. */
export interface NotesTab {
  /** The book's chapters with their places (`describe`'s, `tocForServer`): the Contents panel loads them as it opens. */
  toc: MapChapter[]
  /** The key of the entry the reader is in (`toc-N`), or null. */
  currentKey: string | null
  insights: BookInsight[]
  checkpoints: Checkpoint[]
  /** With no network the notes are not asked for: the tab says so (reading never waits for them). */
  online: boolean
  /** ADR-036: the notes of the friend who shares the book, when the reader turned them on. */
  friend?: { name: string; notes: SharedMaterials['notes'] } | null
}

/**
 * #1956: the Notes tab of the reading screen's Contents panel, read-only. "This chapter": the notes of the chapter the
 * reader is in (its row, a part's chapter or a whole chapter, as the book page groups them). "Whole book": the book
 * page's Notes tab (`BookNotes`). Opening it changes nothing on the page: the reading position stays.
 */
export function ReaderNotes({ toc, currentKey, insights: own, checkpoints, online, friend }: NotesTab) {
  const { t } = useTranslation()
  const [scope, setScope] = useState<'chapter' | 'book'>('chapter')
  if (!online) return <p className="reader-toc-drawer__empty">{t('reader.notes.offline')}</p>
  const theirs = friend ? friendInsights(friend.notes, toc) : []
  const insights = [...own, ...theirs]
  const sourceOf = (i: BookInsight) => (friend && theirs.includes(i) ? t('library.grants.from', { name: friend.name }) : undefined)
  const row = currentKey ? chapterRows(toc).rowOf.get(currentKey) ?? null : null
  const chapter = row ? chapterMap({ toc, at: null, frontier: null, finished: false, insights, checkpoints }).chapters.find((c) => c.key === row) : undefined
  const source = (i: BookInsight) => sourceOf(i) ?? t(i.source === 'reader' ? 'library.notes.yours' : 'library.notes.assistant')
  return (
    <div className="reader-notes">
      <div className="reader-notes__scope" role="group" aria-label={t('reader.notes.scope')}><Drop />
        {(['chapter', 'book'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={scope === s} className={`reader-notes__scope-btn${scope === s ? ' active' : ''}`} onClick={() => setScope(s)}>
            {t(s === 'chapter' ? 'reader.notes.thisChapter' : 'reader.notes.wholeBook')}
          </button>
        ))}
      </div>
      {scope === 'book' ? (
        <BookNotes toc={toc} insights={insights} checkpoints={checkpoints} sourceOf={sourceOf} />
      ) : chapter && chapter.insights.length + chapter.checkpoints.length > 0 ? (
        <ol className="book-insights__list">
          {chapter.insights.map((x) => (
            <InsightItem key={x.id} insight={x} source={source(x)}
              scope={x.chapterSlug && x.chapterSlug !== chapter.key ? insightChapterLabel(x) ?? undefined : undefined} />
          ))}
          {chapter.checkpoints.map((x) => (
            <li key={x.id} className="book-map__checkpoint">
              <CheckpointItem checkpoint={x} source={t('library.notes.discussion')}
                scope={x.chapterKey && x.chapterKey !== chapter.key ? toc.find((e) => e.key === x.chapterKey)?.title : undefined} />
            </li>
          ))}
        </ol>
      ) : (
        // The chapters come with the panel (the page's `describe`): until then no chapter can be named, so not "no notes".
        <p className="reader-toc-drawer__empty">{t(toc.length === 0 && insights.length + checkpoints.length > 0 ? 'reader.notes.loading' : 'reader.notes.chapterEmpty')}</p>
      )}
    </div>
  )
}
