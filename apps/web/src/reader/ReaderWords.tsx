import { useState } from 'react'
import { chapterRows, type BookWord, type MapChapter } from '@textstack/shared'
import { useTranslation } from '../hooks/useTranslation'
import { Drop } from '../components/Drop'

/** #1958: what the Words tab of the Contents panel reads. */
export interface WordsTab {
  /** The book's chapters with their places, as the Notes tab has them. */
  toc: MapChapter[]
  /** The key of the entry (or section) the reader is in, or null. */
  currentKey: string | null
  /** The saved words with an example in this book; null while they load. */
  words: BookWord[] | null
  /** The words could not be read (no network on a first pull): the tab says so. */
  failed: boolean
}

/**
 * #1958: the Words tab of the reading screen's Contents panel: the saved words of this book, read-only. Saved words only:
 * no history of the words looked up. "This chapter": the words with an example in the chapter the reader is in (its
 * row, as the Notes tab). "Whole book": all of them; a word saved before words kept their chapter has none and shows
 * only here.
 */
export function ReaderWords({ toc, currentKey, words, failed }: WordsTab) {
  const { t } = useTranslation()
  const [scope, setScope] = useState<'chapter' | 'book'>('chapter')
  if (failed) return <p className="reader-toc-drawer__empty">{t('reader.words.failed')}</p>
  if (!words) return <p className="reader-toc-drawer__empty">{t('reader.words.loading')}</p>
  const { rowOf } = chapterRows(toc)
  const row = currentKey ? rowOf.get(currentKey) ?? currentKey : null
  const shown = scope === 'book' ? words : words.filter((w) => w.chapterKeys.some((k) => (rowOf.get(k) ?? k) === row))
  return (
    <div className="reader-notes">
      <div className="reader-notes__scope" role="group" aria-label={t('reader.words.scope')}><Drop />
        {(['chapter', 'book'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={scope === s} className={`reader-notes__scope-btn${scope === s ? ' active' : ''}`} onClick={() => setScope(s)}>
            {t(s === 'chapter' ? 'reader.notes.thisChapter' : 'reader.notes.wholeBook')}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="reader-toc-drawer__empty">{t(scope === 'book' ? 'reader.words.bookEmpty' : 'reader.words.chapterEmpty')}</p>
      ) : (
        <ul className="reader-words">
          {shown.map((w) => (
            // The book's text and the reader's words: React text only.
            <li key={w.id} className="reader-words__item">
              <span className="reader-words__word">{w.word}</span>
              {(w.translation || w.definition) && <span className="reader-words__meaning">{w.translation || w.definition}</span>}
              {w.sentence && <span className="reader-words__sentence">{w.sentence}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
