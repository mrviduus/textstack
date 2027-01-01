import { useRef, useState, type KeyboardEvent } from 'react'
import { AssistantPanel } from '../components/library/AssistantPanel'
import { usePhone } from '../hooks/usePhone'
import { useTranslation } from '../hooks/useTranslation'

/**
 * #2103: the ⋯ menu of the reader's bar, for the actions a reader needs rarely: the reading settings, and "Report a
 * problem" for an account (`onReport`). A bottom sheet on a phone, a small panel on a wide screen (`AssistantPanel`).
 * A guest has the settings only: a menu of one item is an extra tap, so their button opens the settings at once.
 */
export function ReaderMore({ onSettings, onReport, onOpen }: { onSettings: () => void; onReport?: () => void; onOpen: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const label = t('v2Reader.more')
  // The sheet of a phone takes the focus itself, and remembers ⋯ to give it back: an autofocused item would hide ⋯ from it.
  const phone = usePhone()

  // The focus goes to ⋯ first: what opens next takes it from there, and gives it back there when it closes.
  const leave = (next?: () => void) => { button.current?.focus(); setOpen(false); next?.() }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') return
    // The reader's own keys (arrows, Space, Escape: the page and the bars) stay out of the menu.
    e.stopPropagation()
    if (e.key === 'Escape') leave()
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    const at = items.indexOf(document.activeElement as HTMLElement)
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
  }

  const settingsIcon = (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="8" cy="6" r="2" fill="currentColor" />
      <circle cx="16" cy="12" r="2" fill="currentColor" />
      <circle cx="10" cy="18" r="2" fill="currentColor" />
    </svg>
  )
  if (!onReport) {
    return (
      <button type="button" className="reader-top-bar__btn" aria-haspopup="dialog" aria-label={t('v2Reader.settings')} title={t('v2Reader.settings')} onClick={onSettings}>
        {settingsIcon}
      </button>
    )
  }

  return (
    <AssistantPanel open={open} onClose={() => setOpen(false)} role="menu" label={label} reader button={
      <button ref={button} type="button" className="reader-top-bar__btn" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label}
        onClick={() => { if (!open) onOpen(); setOpen(!open) }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      </button>
    }>
      <div className="reader-more" role="presentation" onKeyDown={onKeyDown}>
        <button type="button" role="menuitem" className="assistant-btn assistant-btn--row" autoFocus={!phone} onClick={() => leave(onSettings)}>
          {settingsIcon}
          {t('v2Reader.settings')}
        </button>
        <button type="button" role="menuitem" className="assistant-btn assistant-btn--row" onClick={() => leave(onReport)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
            <path d="M12 7v4M12 14h.01" />
          </svg>
          {t('v2Reader.report')}
        </button>
      </div>
    </AssistantPanel>
  )
}
