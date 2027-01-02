import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { chapterMap, insightChapterLabel, type BookInsight, type Checkpoint, type MapChapter } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { InsightItem } from './InsightItem'
import { CheckpointItem } from './CheckpointItem'

/** #1959: how the Notes tab writes. Online, signed in; on a friend's book too: the notes are the reader's own. */
export interface NotesEdit {
  /** The reader's note on a chapter (`chapterKey`) or the whole book (null): a second save on the same one edits it. */
  save: (chapterKey: string | null, text: string) => Promise<unknown>
  /** Deletes an insight of either source. */
  remove: (id: string) => Promise<unknown>
}

/** The form's value for "the whole book": a `<select>` has no null. */
const WHOLE = ''

/**
 * #1954: the Notes tab of the book page. The notes about the whole book first, then one group for each chapter that
 * has notes, in the order of the book. Each record keeps its own fields and date, and says where it came from: the
 * assistant (an insight), the reader (an insight the reader wrote, #1959) or a discussion (a checkpoint).
 * With no Contents (`toc` empty), one list: each record names its chapter.
 * With `readerBase` (#2111), the title of a group opens its chapter in the reader.
 * `sourceOf` names where a note came from when it is not the reader's own (a friend's); undefined: the usual label.
 * With `edit` (#1959): "Write a note", Edit on the reader's own notes, Delete on all insights.
 */
export function BookNotes({ toc, insights, checkpoints, edit, readerBase, sourceOf }: { toc: MapChapter[]; insights: BookInsight[]; checkpoints: Checkpoint[]; edit?: NotesEdit; readerBase?: string; sourceOf?: (i: BookInsight) => string | undefined }) {
  const { t } = useTranslation()
  /** The open form's chapter (WHOLE for the whole book), or null: no form. */
  const [writing, setWriting] = useState<string | null>(null)
  const [deleteFailed, setDeleteFailed] = useState(false)
  /** The insight whose Delete asks "Delete this note?" now. */
  const [confirming, setConfirming] = useState<string | null>(null)
  const { chapters, wholeBook } = chapterMap({ toc, at: null, frontier: null, finished: false, insights, checkpoints })
  const titleOf = new Map(toc.map((e) => [e.key, e.title]))
  const source = (i: BookInsight) => sourceOf?.(i) ?? t(i.source === 'reader' ? 'library.notes.yours' : 'library.notes.assistant')

  const remove = async (i: BookInsight) => {
    if (!edit) return
    setConfirming(null)
    setDeleteFailed(false)
    try { await edit.remove(i.id) } catch { setDeleteFailed(true) }
  }
  const actions = (i: BookInsight) => edit && (confirming === i.id ? (
    <span role="group" aria-label={t('library.notes.deleteConfirm')} className="book-insights__confirm">
      {t('library.notes.deleteConfirm')}
      <button type="button" className="book-insights__action" onClick={() => remove(i)}>{t('library.notes.delete')}</button>
      <button type="button" className="book-insights__action" onClick={() => setConfirming(null)}>{t('common.cancel')}</button>
    </span>
  ) : (
    <>
      {/* A note on a chapter the current file does not have (a new edition) cannot be saved again: Delete only. */}
      {i.source === 'reader' && (i.chapterSlug === null || chapters.some((c) => c.key === i.chapterSlug)) && (
        <button type="button" className="book-insights__action" onClick={() => setWriting(i.chapterSlug ?? WHOLE)}>{t('library.notes.edit')}</button>
      )}
      <button type="button" className="book-insights__action" onClick={() => setConfirming(i.id)}>{t('library.notes.delete')}</button>
    </>
  ))

  /** `key`: the group's chapter; a record about another one (a sub-chapter) names it. */
  const items = (ins: BookInsight[], cps: Checkpoint[], key: string | null) => (
    <ol className="book-insights__list">
      {ins.map((x) => (
        <InsightItem key={x.id} insight={x} source={source(x)} actions={actions(x)}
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

  const top = edit && (
    <>
      {writing === null ? (
        <button type="button" className="book-notes__write" onClick={() => setWriting(WHOLE)}>{t('library.notes.write')}</button>
      ) : (
        <NoteForm key={writing} chapters={chapters} insights={insights} initial={writing} save={edit.save} onDone={() => setWriting(null)} />
      )}
      {deleteFailed && <p className="book-notes__error" role="alert">{t('library.notes.deleteFailed')}</p>}
    </>
  )

  if (insights.length + checkpoints.length === 0) {
    return <div className="book-notes">{top}<p className="book-tabs__empty">{t('library.bookTabs.noNotes')}</p></div>
  }
  // No Contents: one list, with no "whole book" heading over the notes of a chapter.
  if (toc.length === 0) return <div className="book-notes">{top}{items(wholeBook.insights, wholeBook.checkpoints, null)}</div>
  return (
    <div className="book-notes">
      {top}
      {wholeBook.insights.length + wholeBook.checkpoints.length > 0 && (
        <section className="book-notes__group" aria-labelledby="book-notes-whole">
          <h2 id="book-notes-whole" className="book-notes__title">{t('library.notes.wholeBook')}</h2>
          {items(wholeBook.insights, wholeBook.checkpoints, null)}
        </section>
      )}
      {chapters.filter((c) => c.insights.length + c.checkpoints.length > 0).map((c) => (
        <section key={c.key} className="book-notes__group" aria-labelledby={`book-notes-${c.key}`}>
          <h2 id={`book-notes-${c.key}`} className="book-notes__title">
            {/* As in the Chapters tab: only an entry of the contents opens. */}
            {readerBase && c.key.startsWith('toc-')
              ? <Link className="book-map__title-link" to={`${readerBase}/read?chapter=${c.key}`}>{c.title}</Link>
              : c.title}
          </h2>
          {items(c.insights, c.checkpoints, c.key)}
        </section>
      ))}
    </div>
  )
}

/**
 * The reader's note on one chapter or the whole book. A chapter that has the reader's note opens with its text: saving
 * edits it (one note of the reader per chapter, #1959).
 */
function NoteForm({ chapters, insights, initial, save, onDone }: {
  chapters: { key: string; title: string }[]
  insights: BookInsight[]
  initial: string
  save: NotesEdit['save']
  onDone: () => void
}) {
  const { t } = useTranslation()
  const own = (key: string) => insights.find((i) => i.source === 'reader' && (i.chapterSlug ?? WHOLE) === key)?.text ?? ''
  const [key, setKey] = useState(initial)
  /** #2111: what the reader typed, by chapter: a change of the chapter never loses it. */
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const text = drafts[key] ?? own(key)
  const setText = (value: string) => setDrafts((d) => ({ ...d, [key]: value }))
  // The text goes with the reader to a chapter that has no text yet; a chapter with a note shows its own.
  const choose = (next: string) => {
    if (drafts[key]?.trim() && !(drafts[next] ?? own(next)).trim()) setDrafts(({ [key]: typed, ...rest }) => ({ ...rest, [next]: typed }))
    setKey(next)
  }
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setState('saving')
    try {
      await save(key === WHOLE ? null : key, text.trim())
      onDone()
    } catch {
      setState('failed')
    }
  }
  return (
    <form className="book-notes__form" onSubmit={submit}>
      <label className="book-notes__field">
        {t('library.notes.about')}
        <select value={key} onChange={(e) => choose(e.target.value)}>
          <option value={WHOLE}>{t('library.notes.wholeBook')}</option>
          {chapters.map((c) => <option key={c.key} value={c.key}>{c.title}</option>)}
        </select>
      </label>
      <textarea aria-label={t('library.notes.text')} value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={20000} autoFocus />
      {state === 'failed' && <p className="book-notes__error" role="alert">{t('library.notes.saveFailed')}</p>}
      <div className="book-notes__form-actions">
        <button type="submit" className="book-notes__save press-main" disabled={state === 'saving' || !text.trim()}>{t('common.save')}</button>
        <button type="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}
