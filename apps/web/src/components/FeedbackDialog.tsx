import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, capabilitiesFor, chooseChat, connectedAssistants, feedbackApi, feedbackBrief, type Assistant, type FeedbackKind } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useAssistantLauncher } from '../hooks/useAssistantLauncher'
import { platform } from '../platform'
import { useTranslation } from '../hooks/useTranslation'
import { AssistantPick } from './library/AssistantPanel'
import { Sheet } from './Sheet'
import { emit } from '../lib/telemetry/navTelemetry'

interface Draft { text: string; kind: FeedbackKind | null }
const EMPTY: Draft = { text: '', kind: null }

/** The feedback not sent yet: it stays when the sheet closes, until a send succeeds. */
let draft = EMPTY

/** The optional categories. The word goes before the text, so the title of the GitHub issue has it (no field of its own). */
const KINDS = [
  { kind: 'bug', icon: 'bug_report', word: 'Bug: ', label: 'profile.feedback.bug' },
  { kind: 'idea', icon: 'lightbulb', word: 'Idea: ', label: 'profile.feedback.idea' },
] as const

const PROBLEMS = {
  empty: 'profile.feedback.empty',
  failed: 'profile.feedback.failed',
  limit: 'profile.feedback.limit',
} as const

/** The pick opens at the end of a sheet that scrolls. Not inline: a new function would scroll again on each render. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' })

/** The server takes 5000 characters, the word of the category included. */
const MAX_TEXT = 4990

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
 * text stays, also when the sheet closes, and the reader sends it again. The sheet does not close during a send.
 * "Write with your assistant" opens Claude or ChatGPT with the draft: the assistant asks questions and sends the
 * report itself. The same launcher as the book's Discuss (`useAssistantLauncher`): the connected one, the remembered
 * one of two (or a pick), and with none connected the remembered one or ChatGPT. The button waits for the grants and
 * the app, so the click opens the chat at once and no popup blocker eats it.
 */
export function FeedbackDialog({ onClose, from }: { onClose: () => void; from?: string }) {
  const { t } = useTranslation()
  const [{ text, kind }, setDraft] = useState(draft)
  const [state, setState] = useState<keyof typeof PROBLEMS | 'sending' | 'sent' | null>(null)
  const [app, setApp] = useState<string | null>(null)
  const [opened, setOpened] = useState<Assistant | null>(null)
  const launcher = useAssistantLauncher()
  const words = useRef<HTMLTextAreaElement>(null)
  // Set at once, before the next render: a double tap sends one report.
  const sending = useRef(false)

  useEffect(() => { void appName(from).then(setApp) }, [from])

  const change = (next: Partial<Draft>) => { draft = { ...draft, ...next }; setDraft(draft) }

  const choice = launcher.grants && app ? chooseChat(launcher.grants, launcher.remembered, { requireConnection: false }) : null
  // Nothing connected: the chat cannot send, so it gives the text back for Send here.
  const connected = !!launcher.grants && connectedAssistants(launcher.grants).length > 0
  // The live draft (not this render's text): the pick may stay open while the reader types.
  const brief = () => feedbackBrief(draft.text, app ?? 'web', connected, draft.kind)
  const withAssistant = () => {
    if (choice?.kind === 'open') { void launcher.launch(brief); setOpened(choice.assistant) }
    else if (choice?.kind === 'pick') launcher.choose(brief)
  }
  const pick = (a: Assistant) => { launcher.pick(a); setOpened(a) }
  const name = (a: Assistant) => t(`library.assistant.${a}`)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (sending.current) return
    if (!text.trim()) {
      setState('empty')
      words.current?.focus()
      return
    }
    sending.current = true
    setState('sending')
    try {
      await feedbackApi.send((KINDS.find((k) => k.kind === kind)?.word ?? '') + text.trim(), await appName(from))
      draft = EMPTY
      platform.haptic('success')
      setState('sent')
    } catch (err) {
      setState(err instanceof ApiError && err.status === 429 ? 'limit' : 'failed')
    } finally {
      sending.current = false
    }
  }

  const busy = state === 'sending'
  const problem = state && state !== 'sending' && state !== 'sent' ? PROBLEMS[state] : null

  return (
    <Sheet open onClose={() => { if (!busy) onClose() }} title={t('profile.feedback.title')} className="feedback-sheet">
      {state === 'sent' ? (
        <div className="feedback-sheet__sent">
          <span className="material-icons-outlined" aria-hidden="true">check_circle</span>
          <p role="status" id="feedback-sent">{t('profile.feedback.sent')}</p>
          {/* The form is gone and the focus with it: Done takes it. */}
          <button type="button" className="assistant-btn" autoFocus aria-describedby="feedback-sent" onClick={onClose}>{t('profile.feedback.done')}</button>
        </div>
      ) : (
        <form className="feedback-sheet__form" onSubmit={(e) => void send(e)} aria-busy={busy}>
          <p className="feedback-sheet__hint">{t('profile.feedback.why')}</p>
          <div className="feedback-sheet__kinds" role="group" aria-label={t('profile.feedback.kind')}>
            {KINDS.map((k) => (
              <button key={k.kind} type="button" className="assistant-btn feedback-sheet__kind" aria-pressed={kind === k.kind} disabled={busy} onClick={() => change({ kind: kind === k.kind ? null : k.kind })}>
                <span className="material-icons-outlined" aria-hidden="true">{k.icon}</span>
                {t(k.label)}
              </button>
            ))}
          </div>
          <textarea
            ref={words}
            className="feedback-sheet__words"
            aria-label={t('profile.feedback.prompt')}
            aria-invalid={state === 'empty'}
            aria-describedby={problem ? 'feedback-problem' : undefined}
            placeholder={t('profile.feedback.prompt')}
            rows={5}
            maxLength={MAX_TEXT}
            readOnly={busy}
            value={text}
            onChange={(e) => { change({ text: e.target.value }); if (state === 'empty') setState(null) }}
          />
          {problem && <p className="feedback-sheet__problem" role="alert" id="feedback-problem">{t(problem)}</p>}
          {/* Not `disabled` during a send: the button would lose the focus. `send` refuses the second tap. */}
          <button type="submit" className="assistant-btn assistant-btn--primary" aria-disabled={busy}>
            {busy && <span className="feedback-sheet__spinner" aria-hidden="true" />}
            {t(busy ? 'profile.feedback.sending' : 'profile.feedback.send')}
          </button>
          <div className="feedback-sheet__assistant">
            <button type="button" className="assistant-btn" onClick={withAssistant} disabled={!choice || busy} aria-haspopup={choice?.kind === 'pick' ? 'menu' : undefined} aria-expanded={choice?.kind === 'pick' ? launcher.pending : undefined}>
              {t('profile.feedback.withAssistant')}
            </button>
            {launcher.pending && (
              <div className="feedback-sheet__pick" role="menu" aria-label={t('library.assistant.pickTitle')} ref={intoView}>
                <AssistantPick onPick={pick} />
              </div>
            )}
            {/* Only when the button can be tapped: offline the grants do not load, and the button stays off. */}
            {choice && !opened && !launcher.pending && (
              <p className="feedback-sheet__hint">
                {choice.kind === 'open' && `${t('library.assistant.opensIn', { assistant: name(choice.assistant) })}. `}
                {t('profile.feedback.assistantHint')}
              </p>
            )}
            {opened && <p className="feedback-sheet__hint" role="status">{t(connected ? 'profile.feedback.opened' : 'profile.feedback.openedPaste', { name: name(opened) })}</p>}
          </div>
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
