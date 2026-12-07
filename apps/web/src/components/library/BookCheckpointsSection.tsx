import { useEffect, useState } from 'react'
import { insightDateLabel, syncApi, type Checkpoint } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'

const SECTIONS = ['readerThoughts', 'assistantSuggestions', 'conclusions', 'openQuestions'] as const

/**
 * "Your conversations": the checkpoints that the reader's assistant saved into this book over MCP (#1405),
 * newest first. Each one opens to its four sections. Read-only.
 *
 * Renders nothing when the book has none or the list fails to load, as the insights section does: the
 * feature needs a connected assistant, and its prompt lives next to the connect button.
 */
export function BookCheckpointsSection({ bookId }: { bookId: string }) {
  const { t } = useTranslation()
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([])

  useEffect(() => {
    let cancelled = false
    setCheckpoints([])
    syncApi.listCheckpoints(bookId)
      .then(rows => { if (!cancelled) setCheckpoints(rows) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [bookId])

  if (checkpoints.length === 0) return null

  return (
    <section className="book-insights" aria-labelledby="book-checkpoints-title">
      <h2 className="book-insights__title" id="book-checkpoints-title">{t('library.checkpoints.title')}</h2>
      <p className="book-insights__lead">{t('library.checkpoints.lead')}</p>

      <div className="book-insights__list">
        {checkpoints.map(c => (
          <details key={c.id} className="book-insights__item book-checkpoint">
            <summary className="book-checkpoint__summary">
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
        ))}
      </div>
    </section>
  )
}
