import { useState, type FormEvent } from 'react'
import { feedbackApi } from '@textstack/shared'
import { platform } from '../../platform'
import { useTranslation } from '../../hooks/useTranslation'

/** "android 1.2.0 (121)" in the Android app, "web" on the website. */
async function appName(): Promise<string> {
  const info = await platform.appBuild?.().catch(() => null)
  return info ? `android ${info.version} (${info.build})` : 'web'
}

/**
 * The Profile tab's "Send feedback" (#1790), for an account. The text becomes a public GitHub issue. When the send
 * fails, the text stays, and the reader taps Send again.
 */
export function FeedbackRow() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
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
      setText('')
      setOpen(false)
      setState('sent')
    } catch {
      setState('failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="profile-page__row" aria-expanded={open} onClick={() => { setOpen(!open); setState(null) }}>
        <span className="material-icons-outlined" aria-hidden="true">feedback</span>
        <span className="profile-page__row-label">
          {t('profile.feedback.label')}
          <span className="profile-page__row-sub">{t('profile.feedback.why')}</span>
        </span>
      </button>
      {open && (
        <form className="profile-page__feedback" onSubmit={(e) => void send(e)}>
          <textarea
            className="profile-modal__input"
            aria-label={t('profile.feedback.prompt')}
            placeholder={t('profile.feedback.prompt')}
            rows={4}
            maxLength={5000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="profile-modal__btn" disabled={busy || !text.trim()}>{t('profile.feedback.send')}</button>
        </form>
      )}
      {state === 'sent' && <p className="profile-modal__hint" role="status">{t('profile.feedback.sent')}</p>}
      {state === 'failed' && <p className="profile-modal__error" role="alert">{t('profile.feedback.failed')}</p>}
    </>
  )
}
