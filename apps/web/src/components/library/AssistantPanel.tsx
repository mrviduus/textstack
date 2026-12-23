import { useEffect, useRef, type ReactNode } from 'react'
import type { Assistant } from '@textstack/shared'
import { usePhone } from '../../hooks/usePhone'
import { useTranslation } from '../../hooks/useTranslation'
import { AssistantLogo } from '../../reader/assistant/AssistantLogo'
import { Sheet } from '../Sheet'

/** The classes of a `Sheet` in the reading screen: its colors come from the reading theme, not from the app's. */
export const READER_SHEET = 'reader-sheet reader-assistant'

/**
 * An assistant button with its panel (#2068): on a phone-width screen a bottom sheet, above that a small panel under
 * the button. `role` and `label` name the content in both. The sheet has its own close button, Escape and Back; the
 * small panel closes on Escape, a click outside, or a tap in the book.
 */
export function AssistantPanel({ open, onClose, button, role, label, reader = false, children }: {
  open: boolean
  onClose: () => void
  button: ReactNode
  role: 'menu' | 'group'
  label: string
  /** In the bar of the reading screen: the reading theme, and the small panel opens to the left. */
  reader?: boolean
  children: ReactNode
}) {
  const phone = usePhone()
  const root = useRef<HTMLSpanElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    if (!open) return
    // A tap in the reader's book frame never reaches this document: the window loses focus instead.
    const onBlur = () => close.current()
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [open])

  useEffect(() => {
    if (!open || phone) return
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) close.current() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open, phone])

  const content = (className: string) => <div className={className} role={role} aria-label={label}>{children}</div>
  return (
    <span className="assistant-menu" ref={root}>
      {button}
      {phone
        ? <Sheet open={open} onClose={onClose} title={label} className={reader ? READER_SHEET : undefined}>{content('assistant-menu__content')}</Sheet>
        : open && content(`assistant-menu__content assistant-menu__list${reader ? ' assistant-menu__list--end reader-assistant' : ''}`)}
    </span>
  )
}

/** Both assistants are connected: the choice between them, one row each. */
export function AssistantPick({ onPick }: { onPick: (assistant: Assistant) => void }) {
  const { t } = useTranslation()
  return (
    <>
      <span className="assistant-menu__title">{t('library.assistant.pickTitle')}</span>
      {(['claude', 'chatgpt'] as const).map((a) => (
        <button key={a} type="button" role="menuitem" className="assistant-btn assistant-btn--row" onClick={() => onPick(a)}>
          <AssistantLogo assistant={a} />
          {t(`library.assistant.${a}`)}
        </button>
      ))}
    </>
  )
}
