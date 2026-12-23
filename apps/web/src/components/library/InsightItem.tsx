import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { insightDateLabel, type BookInsight } from '@textstack/shared'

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
