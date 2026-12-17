import { useEffect, useState } from 'react'
import { insightDateLabel, syncApi, type Checkpoint } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'

const SECTIONS = ['readerThoughts', 'assistantSuggestions', 'conclusions', 'openQuestions'] as const

/** The checkpoints of the book, newest first; none while they load or when the list fails to load. */
export function useCheckpoints(bookId: string | null): Checkpoint[] {
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([])
  useEffect(() => {
    setCheckpoints([])
    if (!bookId) return
    let cancelled = false
    syncApi.listCheckpoints(bookId)
      .then(rows => { if (!cancelled) setCheckpoints(rows) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [bookId])
  return checkpoints
}

/**
 * "Your conversations": the checkpoints that the reader's assistant saved into this book over MCP (#1405),
 * newest first. Each one opens to its four sections. Read-only. The book page shows it for a book with no chapters;
 * a book with chapters shows them under their chapter (#1907).
 *
 * Renders nothing when the book has none or the list fails to load, as the insights section does: the
 * feature needs a connected assistant, and its prompt lives next to the connect button.
 */
export function BookCheckpointsSection({ checkpoints }: { checkpoints: Checkpoint[] }) {
  const { t } = useTranslation()
  if (checkpoints.length === 0) return null

  return (
    <section className="book-insights" aria-labelledby="book-checkpoints-title">
      <h2 className="book-insights__title" id="book-checkpoints-title">{t('library.checkpoints.title')}</h2>
      <p className="book-insights__lead">{t('library.checkpoints.lead')}</p>

      <div className="book-insights__list">
        {checkpoints.map(c => <CheckpointItem key={c.id} checkpoint={c} />)}
      </div>
    </section>
  )
}

/** One checkpoint, folded: its scope (another chapter than the one it is under, #1907), date and topic; open, its four sections. */
export function CheckpointItem({ checkpoint: c, scope, source }: { checkpoint: Checkpoint; scope?: string; source?: string }) {
  const { t } = useTranslation()
  return (
    <details className="book-insights__item book-checkpoint">
      <summary className="book-checkpoint__summary">
        {scope && <span className="book-insights__scope">{scope}</span>}
        {source && <span className="book-insights__source">{source}</span>}
        <time className="book-insights__date" dateTime={c.createdAt}>{insightDateLabel({ updatedAt: c.createdAt })}</time>
        <span className="book-insights__question">{c.topic}</span>
      </summary>
      {SECTIONS.filter(s => c[s].length > 0).map(s => (
        <div key={s} className="book-checkpoint__section">
          <h3 className="book-insights__scope">{t(`library.checkpoints.${s}`)}</h3>
          <ul className="book-checkpoint__items">
            {c[s].map((item, i) => <li key={i}>{item}</li>)}
          </ul>
        </div>
      ))}
    </details>
  )
}
