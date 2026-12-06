import { useEffect, useState, type FormEvent } from 'react'
import {
  REVIEW_ASSISTANT_KEY, capabilitiesFor, chooseChat, feedbackApi, feedbackBrief, handoffUrl, parseAssistant, type Assistant,
} from '@textstack/shared'
import { listOAuthGrants } from '../api/oauth'
import { ConnectAssistantDialog } from './library/ReviewChapterButton'
import { useAuth } from '../context/AuthContext'
import { platform } from '../platform'
import { useTranslation } from '../hooks/useTranslation'
import { Sheet } from './Sheet'
import { emit } from '../lib/telemetry/navTelemetry'

/** The text not sent yet: it stays when the sheet closes by mistake, until a send succeeds. */
let draft = ''

/** "android 1.2.0 (121)" in the Android app, "web" on the website. */
async function appName(): Promise<string> {
  const info = await platform.appBuild?.().catch(() => null)
  return info ? `android ${info.version} (${info.build})` : 'web'
}

const remembered = (): Assistant | null => {
  try { return parseAssistant(localStorage.getItem(REVIEW_ASSISTANT_KEY)) } catch { return null }
}
const remember = (a: Assistant) => {
  try { localStorage.setItem(REVIEW_ASSISTANT_KEY, a) } catch { /* private mode: just don't remember */ }
}
const NAME: Record<Assistant, string> = { claude: 'Claude', chatgpt: 'ChatGPT' }

/**
 * "Send feedback" (#1790, #1824), for an account. The text becomes a public GitHub issue. When the send fails, the
 * text stays, also when the sheet closes, and the reader taps Send again. The sheet does not close during a send.
 * "Write it with an assistant" opens the reader's connected Claude or ChatGPT with the draft: the assistant asks
 * questions and sends the report itself. The same rules as the chapter Discuss (`chooseChat`): none connected shows
 * how to connect, two ask which one. The grants and the app load when the sheet opens, so the click opens the chat
 * at once and no popup blocker eats it.
 */
export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [text, setText] = useState(draft)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<'sent' | 'failed' | null>(null)
  const [grants, setGrants] = useState<{ clientName: string }[] | null>(null)
  const [app, setApp] = useState('web')
  const [picking, setPicking] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [opened, setOpened] = useState<Assistant | null>(null)

  useEffect(() => {
    listOAuthGrants().then(setGrants, () => setGrants([]))
    void appName().then(setApp)
  }, [])

  const choice = grants ? chooseChat(grants, remembered()) : null
  const openChat = (a: Assistant) => {
    setPicking(false)
    setOpened(a)
    window.open(handoffUrl(a, feedbackBrief(text, app)), '_blank', 'noopener,noreferrer')
  }
  const withAssistant = () => {
    if (!choice) return
    if (choice.kind === 'none') return setConnecting(true)
    if (choice.kind === 'pick') return setPicking((p) => !p)
    openChat(choice.assistant)
  }

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    setState(null)
    try {
      await feedbackApi.send(text.trim(), app)
      draft = ''
      setState('sent')
    } catch {
      setState('failed')
    } finally {
      setBusy(false)
    }
  }

  if (connecting) return <ConnectAssistantDialog onClose={() => setConnecting(false)} />

  return (
    <Sheet open onClose={() => { if (!busy) onClose() }} title={t('profile.feedback.label')} className="feedback-sheet">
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
            onChange={(e) => { draft = e.target.value; setText(draft) }}
          />
          <button type="submit" className="profile-modal__btn" disabled={busy || !text.trim()}>{t('profile.feedback.send')}</button>
          {state === 'failed' && <p className="profile-modal__error" role="alert">{t('profile.feedback.failed')}</p>}
          <span className="feedback-sheet__assistant">
            <button type="button" className="feedback-sheet__with" onClick={withAssistant} disabled={!choice} aria-haspopup={choice?.kind === 'pick' ? 'menu' : undefined} aria-expanded={choice?.kind === 'pick' ? picking : undefined}>
              {choice?.kind === 'open' ? t('profile.feedback.withOne', { name: NAME[choice.assistant] }) : t('profile.feedback.withAssistant')}
            </button>
            {picking && (
              <span className="review-chapter__menu" role="menu" aria-label={t('chapterReview.pickTitle')}>
                <button type="button" role="menuitem" onClick={() => { remember('claude'); openChat('claude') }}>Claude</button>
                <button type="button" role="menuitem" onClick={() => { remember('chatgpt'); openChat('chatgpt') }}>ChatGPT</button>
              </span>
            )}
          </span>
          {opened && <p className="profile-modal__hint" role="status">{t('profile.feedback.opened', { name: NAME[opened] })}</p>}
        </form>
      )}
    </Sheet>
  )
}

/**
 * The header's feedback icon, for an account. On a phone and in the Android app it is the only way in: the header
 * hides the account menu there. ponytail: a beta size; when the beta ends, give the app another way in first.
 */
export function FeedbackHeaderButton() {
  const { user } = useAuth()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (!capabilitiesFor(user).isAccount) return null
  return (
    <>
      <button type="button" className="site-header__icon-btn" onClick={() => { emit('header.click', { item: 'feedback' }); setOpen(true) }} aria-label={t('profile.feedback.label')} title={t('profile.feedback.label')}>
        <span className="material-icons-outlined" aria-hidden="true">feedback</span>
      </button>
      {open && <FeedbackDialog onClose={() => setOpen(false)} />}
    </>
  )
}
