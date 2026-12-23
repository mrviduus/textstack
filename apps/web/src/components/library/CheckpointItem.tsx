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
