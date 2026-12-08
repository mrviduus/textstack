import { useEffect, useState, type FormEvent } from 'react'
import { capabilitiesFor, chooseChat, connectedAssistants, feedbackApi, feedbackBrief, type Assistant } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useAssistantLauncher } from '../hooks/useAssistantLauncher'
import { platform } from '../platform'
import { useTranslation } from '../hooks/useTranslation'
import { Sheet } from './Sheet'
import { emit } from '../lib/telemetry/navTelemetry'

/** The text not sent yet: it stays when the sheet closes by mistake, until a send succeeds. */
let draft = ''

/**
 * "android 1.2.0 (121)" in the Android app, "web" on the website; then the screen the reader came from, if any
 * ("web, reading screen", #1859). No book title: the report must hold no private data.
 */
async function appName(from?: string): Promise<string> {
  const info = await platform.appBuild?.().catch(() => null)
  const app = info ? `android ${info.version} (${info.build})` : 'web'
  return from ? `${app}, ${from}` : app
}

/**
 * "Send feedback" (#1790, #1824), for an account. The text becomes a GitHub issue in a private repository. When the send fails, the
 * text stays, also when the sheet closes, and the reader taps Send again. The sheet does not close during a send.
 * "Write it with an assistant" opens Claude or ChatGPT with the draft: the assistant asks questions and sends the
 * report itself. The same launcher as the book's Discuss (`useAssistantLauncher`): the connected one, the remembered
 * one of two (or a pick), and with none connected the remembered one or ChatGPT. The button waits for the grants and
 * the app, so the click opens the chat at once and no popup blocker eats it.
 */
export function FeedbackDialog({ onClose, from }: { onClose: () => void; from?: string }) {
  const { t } = useTranslation()
  const [text, setText] = useState(draft)
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<'sent' | 'failed' | null>(null)
  const [app, setApp] = useState<string | null>(null)
  const [opened, setOpened] = useState<Assistant | null>(null)
  const launcher = useAssistantLauncher()

  useEffect(() => { void appName(from).then(setApp) }, [from])

  const choice = launcher.grants && app ? chooseChat(launcher.grants, launcher.remembered, { requireConnection: false }) : null
  // Nothing connected: the chat cannot send, so it gives the text back for Send here.
  const connected = !!launcher.grants && connectedAssistants(launcher.grants).length > 0
  // The live draft (not this render's text): the pick menu may stay open while the reader types.
  const brief = () => feedbackBrief(draft, app ?? 'web', connected)
  const withAssistant = () => {
    if (choice?.kind === 'open') { void launcher.launch(brief); setOpened(choice.assistant) }
    else if (choice?.kind === 'pick') launcher.choose(brief)
  }
  const pick = (a: Assistant) => { launcher.pick(a); setOpened(a) }
  const name = (a: Assistant) => t(`library.assistant.${a}`)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    setState(null)
    try {
      await feedbackApi.send(text.trim(), await appName(from))
      draft = ''
      setState('sent')
    } catch {
      setState('failed')
    } finally {
      setBusy(false)
    }
  }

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
          {/* Only when its button can be tapped: offline the grants do not load, and the button stays off. */}
          {choice && <p className="profile-modal__hint">{t('profile.feedback.assistantHint')}</p>}
          <span className="feedback-sheet__assistant">
            <button type="button" className="feedback-sheet__with" onClick={withAssistant} disabled={!choice} aria-haspopup={choice?.kind === 'pick' ? 'menu' : undefined} aria-expanded={choice?.kind === 'pick' ? launcher.pending : undefined}>
              {choice?.kind === 'open' ? t('profile.feedback.withOne', { name: name(choice.assistant) }) : t('profile.feedback.withAssistant')}
            </button>
            {launcher.pending && (
              <span className="review-chapter__menu" role="menu" aria-label={t('chapterReview.pickTitle')}>
                <span className="review-chapter__menu-title">{t('chapterReview.pickTitle')}</span>
                <button type="button" role="menuitem" onClick={() => pick('claude')}>{name('claude')}</button>
                <button type="button" role="menuitem" onClick={() => pick('chatgpt')}>{name('chatgpt')}</button>
              </span>
            )}
          </span>
          {opened && <p className="profile-modal__hint" role="status">{t(connected ? 'profile.feedback.opened' : 'profile.feedback.openedPaste', { name: name(opened) })}</p>}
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
