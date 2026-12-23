import { useEffect, useState, type FormEvent } from 'react'
import { insightsApi } from '@textstack/shared'
import { useTranslation } from '../hooks/useTranslation'

/** #1960: the chapter a note is written on. `chapterKey`: its key in the synced contents (`chapterKey`). */
export interface NoteChapter { bookId: string; chapterKey: string; title: string | null }

/**
 * #1960: "Write a note" in the end-of-chapter block, next to Discuss. It never blocks reading: it only opens the
 * host's `ChapterNoteSheet`. `saved`: the note of this chapter was saved in this visit. `title` is the book's own
 * text: rendered as text only.
 */
export function ChapterNote({ title, saved, onOpen }: { title: string | null; saved: boolean; onOpen: () => void }) {
  const { t } = useTranslation()
  return (
    <span className="v2-reader__note" data-testid="v2-note">
      {saved && <span role="status">{t('v2Reader.noteSaved')} </span>}
      <button type="button" className="assistant-btn" onClick={onOpen} aria-label={title ? t('v2Reader.noteAria', { title }) : undefined}>
        {t('v2Reader.note')}
      </button>
    </span>
  )
}

/**
 * The note form, out of the end-of-chapter block: that block goes when the end of the chapter leaves the screen
 * (the phone's keyboard can push it off), and the connection can drop. The draft stays until the reader saves or
 * closes. It loads the reader's note on this chapter first: the form holds its text, so a save edits it and never
 * replaces it blind (one note of the reader per chapter, #1959). No form until that note is known.
 */
export function ChapterNoteSheet({ chapter, onClose, onSaved }: { chapter: NoteChapter; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<'loading' | 'editing' | 'saving' | 'failed' | 'loadFailed'>('loading')
  const [text, setText] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { bookId, chapterKey } = chapter

  useEffect(() => {
    let live = true
    setPhase('loading')
    insightsApi.getBookInsights(bookId, true)
      .then((rows) => {
        if (!live) return
        setText(rows.find((i) => i.source === 'reader' && i.chapterSlug === chapterKey)?.text ?? '')
        setPhase('editing')
      })
      .catch(() => { if (live) setPhase('loadFailed') })
    return () => { live = false }
  }, [bookId, chapterKey, attempt])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setPhase('saving')
    try {
      await insightsApi.saveNote(bookId, chapterKey, text.trim())
      onSaved()
    } catch {
      setPhase('failed')
    }
  }

  return (
    <form className="v2-reader__note-sheet" data-testid="v2-note-sheet" role="dialog" aria-label={t('v2Reader.note')} onSubmit={save}>
      {chapter.title && <div className="v2-reader__note-title">{chapter.title}</div>}
      {phase === 'loading' && <span role="status">{t('common.loading')}</span>}
      {phase === 'loadFailed' && (
        <>
          <span role="alert">{t('v2Reader.noteLoadFailed')}</span>
          <button type="button" onClick={() => setAttempt((a) => a + 1)}>{t('v2Reader.retry')}</button>
        </>
      )}
      {(phase === 'editing' || phase === 'saving' || phase === 'failed') && (
        <>
          <textarea aria-label={t('library.notes.text')} value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={20000} autoFocus />
          {phase === 'failed' && <span role="alert">{t('v2Reader.noteFailed')}</span>}
          <button type="submit" disabled={phase === 'saving' || !text.trim()}>{t('common.save')}</button>
        </>
      )}
      <button type="button" onClick={onClose}>{t('common.cancel')}</button>
    </form>
  )
}
