import { useEffect, useState, type ReactNode } from 'react'
import type { Assistant } from '@textstack/shared'
import { AssistantPanel } from '../../components/library/AssistantPanel'
import { ChapterDiscuss, type DiscussState } from './ChapterDiscuss'
import { AssistantLogo } from './AssistantLogo'

/**
 * #1885: "Discuss with your assistant" in the reader's bar, at any moment. A tap shares the chapter the reader is
 * in (the end-of-chapter flow, `onShare`), and a panel (`AssistantPanel`) shows that flow: sharing, then "Open in
 * Claude" (a second tap, so no popup blocker eats the chat). `onOpenChange` lets the reader keep its bars shown meanwhile.
 */
export function BarDiscuss({ label, title, state, onShare, onPick, onOpenChange, assistant = null, className = 'reader-top-bar__btn', icon }: {
  /** The side menu's button and icon, on a phone. */
  className?: string
  icon?: ReactNode
  label: string
  /** #1938: the connected assistant whose logo the button shows; null: a neutral chat icon. */
  assistant?: Assistant | null
  title: string
  state: DiscussState | undefined
  onShare: () => void
  onPick?: (assistant: Assistant) => void
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpenState] = useState(false)
  const setOpen = (next: boolean) => { setOpenState(next); onOpenChange?.(next) }
  // No assistant connected: the host shows the connect dialog in place of this panel. The panel goes in the same render
  // (`open && !connect`): two sheets at once would fight for the focus and the scroll lock.
  const connect = state?.phase === 'connect'
  useEffect(() => { if (connect && open) setOpen(false) }, [connect])

  // The button can go while the panel is open (offline, a page with no Discuss): the host hears of the close.
  useEffect(() => () => onOpenChange?.(false), [])

  const tap = () => {
    if (open) return setOpen(false)
    setOpen(true)
    // Shared already (or sharing): the panel shows where it is; else this tap is the share.
    if (!state || state.phase === 'failed') onShare()
  }

  return (
    <AssistantPanel open={open && !connect} onClose={() => setOpen(false)} role="group" label={label} reader button={
      <button type="button" className={className} onClick={tap} aria-expanded={open} aria-label={label} title={label}>
        {icon ?? <AssistantLogo assistant={assistant} />}
      </button>
    }>
      <span className="assistant-menu__title">{title}</span>
      <ChapterDiscuss title={title} state={state} onShare={onShare} onPick={onPick} />
    </AssistantPanel>
  )
}
