import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from '../../hooks/useTranslation'

/** The longest description kept: as the server's Open Library fill and the reading screen's file read (#1877). */
const MAX_DESCRIPTION = 4000

interface Props {
  text: string | null
  /** Online with a session (a guest's own book too): the description is the server's book. */
  canEdit: boolean
  /** Saves the reader's words ('' clears): the description as saved. */
  onSave: (text: string) => Promise<string | null>
}

/** #1917: the book's description, and the reader's own edit of it (a book with none: Add a description). */
export function BookDescription({ text, canEdit, onSave }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const words = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)

  // Long: the closed text (books.css cuts it to some lines) has more than it shows. The width of the window changes that.
  useLayoutEffect(() => {
    const measure = () => { if (words.current && !open) setLong(words.current.scrollHeight > words.current.clientHeight + 1) }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [text, open, draft])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (draft === null) return
    setSaving(true)
    setFailed(false)
    try {
      await onSave(draft)
      setDraft(null)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  if (!text && !canEdit) return null
  return (
    <div className="user-book-detail__description">
      {draft !== null ? (
        <form className="book-description__form" onSubmit={save}>
          <textarea
            className="book-description__input"
            aria-label={t('library.bookDescription.label')}
            value={draft}
            maxLength={MAX_DESCRIPTION}
            rows={6}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
          />
          {failed && <p className="book-description__error" role="alert">{t('library.bookDescription.failed')}</p>}
          <div className="book-description__buttons">
            <button type="submit" className="book-description__save press-main" disabled={saving}>{t('library.bookDescription.save')}</button>
            <button type="button" className="book-description__cancel" disabled={saving} onClick={() => { setDraft(null); setFailed(false) }}>
              {t('library.bookDescription.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <>
          {/* The file's words, Open Library's or the reader's: React text only. */}
          {text && <p ref={words} className={`book-description__text${open ? '' : ' book-description__text--closed'}`}>{text}</p>}
          {text && long && (
            <button type="button" className="book-description__edit" aria-expanded={open} onClick={() => setOpen(!open)}>
              {t(open ? 'library.bookDescription.less' : 'library.bookDescription.more')}
            </button>
          )}
          {canEdit && (
            <button type="button" className="book-description__edit" onClick={() => setDraft(text ?? '')}>
              {t(text ? 'library.bookDescription.edit' : 'library.bookDescription.add')}
            </button>
          )}
        </>
      )}
    </div>
  )
}
