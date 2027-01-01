import { useId, useState, type FormEvent } from 'react'
import { ApiError, friendsApi, type ReportReason } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { emitDataChanges } from '../../lib/dataEvents'
import { Sheet } from '../Sheet'

const REASONS = {
  harassment: 'safety.reasons.harassment',
  impersonation: 'safety.reasons.impersonation',
  content: 'safety.reasons.content',
  other: 'safety.reasons.other',
} as const satisfies Record<ReportReason, string>

/**
 * "Block or report" (ADR-036 section 8), next to another reader wherever the app shows one: the friends and the requests
 * on the profile, a book card, a public profile, an invite, and the notes of a friend. The sheet says what a block does
 * before the tap. A report does not block: the reader chooses each.
 */
export function ReaderSafety({ userId, name, onBlocked }: { userId: string; name: string; onBlocked?: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="reader-safety__open" aria-haspopup="dialog" aria-label={t('safety.open', { name })} title={t('safety.title')} onClick={() => setOpen(true)}>
        <span className="material-icons-outlined" aria-hidden="true">more_vert</span>
      </button>
      {open && <SafetySheet userId={userId} name={name} onClose={() => setOpen(false)} onBlocked={onBlocked} />}
    </>
  )
}

function SafetySheet({ userId, name, onClose, onBlocked }: { userId: string; name: string; onClose: () => void; onBlocked?: () => void }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [problem, setProblem] = useState<'safety.failed' | 'safety.reportFailed' | 'safety.limit' | 'safety.pick' | null>(null)
  const id = useId()

  const block = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await friendsApi.blockReader(userId)
      onClose()
      onBlocked?.()
      // The books of that reader go from the library too.
      emitDataChanges(['friends', 'user-books', 'shelves'])
    } catch {
      setProblem('safety.failed')
      setBusy(false)
    }
  }

  const report = async (e: FormEvent) => {
    e.preventDefault()
    if (!reason) { setProblem('safety.pick'); return }
    setBusy(true)
    setProblem(null)
    try {
      await friendsApi.reportReader(userId, reason, text.trim())
      setSent(true)
    } catch (err) {
      setProblem(err instanceof ApiError && err.status === 429 ? 'safety.limit' : 'safety.reportFailed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open onClose={() => { if (!busy) onClose() }} title={name} className="reader-safety">
      <p id={`${id}-block`} className="who-can-read__note">{t('safety.blockWhy', { name })}</p>
      <button type="button" className="catalog-readers__button" disabled={busy} aria-describedby={`${id}-block`} onClick={() => void block()}>{t('safety.block', { name })}</button>

      {sent ? <p className="reader-safety__sent" role="status">{t('safety.sent')}</p> : (
        <form className="reader-safety__report" onSubmit={(e) => void report(e)}>
          <fieldset disabled={busy}>
            <legend>{t('safety.report', { name })}</legend>
            {(Object.keys(REASONS) as ReportReason[]).map((r) => (
              <label key={r} className="reader-safety__reason">
                <input type="radio" name={`${id}-reason`} checked={reason === r} onChange={() => { setReason(r); setProblem(null) }} />
                {t(REASONS[r])}
              </label>
            ))}
            <textarea className="reader-safety__words" rows={3} maxLength={friendsApi.MAX_REPORT_TEXT} aria-label={t('safety.words')} placeholder={t('safety.words')} value={text} onChange={(e) => setText(e.target.value)} />
          </fieldset>
          <p className="who-can-read__note">{t('safety.reportWhy')}</p>
          <button type="submit" className="catalog-readers__button" disabled={busy}>{t('safety.send')}</button>
        </form>
      )}
      {problem && <p className="profile-modal__error" role="alert">{t(problem)}</p>}
    </Sheet>
  )
}
