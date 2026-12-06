import { useState, type FormEvent } from 'react'
import { capabilitiesFor, feedbackApi } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { platform } from '../platform'
import { useTranslation } from '../hooks/useTranslation'
import { Sheet } from './Sheet'

/** "android 1.2.0 (121)" in the Android app, "web" on the website. */
async function appName(): Promise<string> {
  const info = await platform.appBuild?.().catch(() => null)
  return info ? `android ${info.version} (${info.build})` : 'web'
}

/**
 * "Send feedback" (#1790, #1824), for an account. The text becomes a public GitHub issue. When the send fails, the
 * text stays, and the reader taps Send again.
 */
export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<'sent' | 'failed' | null>(null)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    setState(null)
    try {
      await feedbackApi.send(text.trim(), await appName())
      setState('sent')
    } catch {
      setState('failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title={t('profile.feedback.label')} className="feedback-sheet">
      {state === 'sent' ? (
        <p className="profile-modal__hint" role="status">{t('profile.feedback.sent')}</p>
      ) : (
        <form className="profile-page__feedback" onSubmit={(e) => void send(e)}>
          <p className="profile-modal__hint">{t('profile.feedback.why')}</p>
          <textarea
            className="profile-modal__input"
            aria-label={t('profile.feedback.prompt')}
            placeholder={t('profile.feedback.prompt')}
            rows={5}
            maxLength={5000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="profile-modal__btn" disabled={busy || !text.trim()}>{t('profile.feedback.send')}</button>
          {state === 'failed' && <p className="profile-modal__error" role="alert">{t('profile.feedback.failed')}</p>}
        </form>
      )}
    </Sheet>
  )
}

/** The header's feedback icon, for an account. ponytail: for the beta; delete it from Header.tsx when it ends. */
export function FeedbackHeaderButton() {
  const { user } = useAuth()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (!capabilitiesFor(user).isAccount) return null
  return (
    <>
      <button type="button" className="site-header__icon-btn" onClick={() => setOpen(true)} aria-label={t('profile.feedback.label')} title={t('profile.feedback.label')}>
        <span className="material-icons-outlined" aria-hidden="true">feedback</span>
      </button>
      {open && <FeedbackDialog onClose={() => setOpen(false)} />}
    </>
  )
}
