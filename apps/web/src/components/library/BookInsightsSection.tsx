import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { insightChapterLabel, insightDateLabel, type BookInsight } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'

/**
 * "What you've worked out" — the conclusions an outside assistant wrote back into
 * this book over MCP.
 *
 * This is the return path, and the reason the write-back is worth having: come
 * back to a book a month later and read the twenty lines that matter instead of
 * the four hundred pages. The server orders them — the book-level overview first,
 * then chapters by number — so this renders the list as it arrives.
 *
 * Renders nothing at all when there is nothing yet. An empty state here would be
 * a tutorial for a feature you can only reach by connecting an assistant, which
 * belongs next to the connect prompt, not on every book page.
 */
interface Props {
  /** From the page's `useBookReviews`. */
  insights: BookInsight[]
}

export function BookInsightsSection({ insights }: Props) {
  const { t } = useTranslation()
  if (insights.length === 0) return null

  return (
    <section className="book-insights" aria-label={t('library.insights.title')}>
      <h2 className="book-insights__title">{t('library.insights.title')}</h2>
      <p className="book-insights__lead">{t('library.insights.lead')}</p>

      <ol className="book-insights__list">
        {insights.map(insight => (
          <InsightItem key={insight.id} insight={insight} scope={insightChapterLabel(insight) ?? t('library.insights.wholeBook')} />
        ))}
      </ol>
    </section>
  )
}

/** #2004: a text this short fits on the summary line of a phone. */
const SHORT = 60

/** #2004: the line of a folded insight: its question, else the first line of its text, with no Markdown marks. */
export function insightTitle(insight: BookInsight): string {
  if (insight.question?.trim()) return insight.question.trim()
  const line = insight.text.split('\n').find((l) => l.trim()) ?? ''
  return line.replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, '').replace(/[*_`]/g, '').trim()
}

/**
 * One insight: its scope (the chapter, or none inside a chapter of the book page's list, #1907), source, date and one
 * line; a tap opens its text (#2004, folded like a discussion checkpoint). `source`: where it came from (#1954).
 * `actions`: its buttons (#1959), in the open part, so a tap on them never folds the entry.
 */
export function InsightItem({ insight, scope, source, actions }: { insight: BookInsight; scope?: string; source?: string; actions?: ReactNode }) {
  const title = insightTitle(insight)
  // A short, plain one-line insight with no question is all in its summary line: no body says it again. A longer one
  // is cut to one line (CSS), so its body shows.
  const body = insight.text.trim() !== title || title.length > SHORT
  return (
    <li className="book-insights__item">
      <details className="book-checkpoint">
        {/* Which chapter, decided once in the shared package: never the number (insightScope.ts). */}
        <summary className="book-checkpoint__summary">
          {scope && <span className="book-insights__scope">{scope}</span>}
          {source && <span className="book-insights__source">{source}</span>}
          {/* When it was last written: a note like this is read months later. */}
          {insightDateLabel(insight) && (
            <time className="book-insights__date" dateTime={insight.updatedAt}>{insightDateLabel(insight)}</time>
          )}
          <span className="book-insights__question book-insights__line">{title}</span>
        </summary>
        {actions && <div className="book-insights__head"><span className="book-insights__actions">{actions}</span></div>}
        {/* react-markdown does not parse raw HTML (no rehype-raw), so assistant output cannot inject markup. */}
        {body && (
          <div className="book-insights__body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{insight.text}</ReactMarkdown>
          </div>
        )}
      </details>
    </li>
  )
}
