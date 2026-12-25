import { useState } from 'react'
import { useTranslation } from '../hooks/useTranslation'
import type { NoteConflict } from '../lib/readerSync'

/**
 * #2126: a note the reader typed that is not saved, because another device changed the note or deleted its highlight.
 * One at a time. It goes only by the reader's choice.
 */
export function NoteConflicts({ items, inert, onResolve }: { items: NoteConflict[]; inert: boolean; onResolve: (d: NoteConflict['draft'], mine: boolean) => void }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState<string | null>(null)
  const item = items[0]
  if (!item) return null
  const { draft, theirs, gone } = item
  const note = draft.note ?? ''
  return (
    <div role="status" className="v2-reader__note-conflict">
      <span>{t(gone ? 'v2Reader.noteGone' : 'v2Reader.noteChanged')}</span>
      <p>{t('v2Reader.noteMine', { note })}</p>
      {!gone && <p>{theirs ? t('v2Reader.noteTheirs', { note: theirs }) : t('v2Reader.noteTheirsNone')}</p>}
      {gone
        ? <button inert={inert} onClick={() => { void navigator.clipboard.writeText(note).then(() => setCopied(note), () => {}) }}>{t(copied === note ? 'v2Reader.noteCopied' : 'v2Reader.noteCopy')}</button>
        : <button inert={inert} onClick={() => onResolve(draft, true)}>{t('v2Reader.noteUseMine')}</button>}{' '}
      <button inert={inert} onClick={() => onResolve(draft, false)}>{t(gone ? 'v2Reader.noteDiscard' : 'v2Reader.noteKeepTheirs')}</button>
    </div>
  )
}
