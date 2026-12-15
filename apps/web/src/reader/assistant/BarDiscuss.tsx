import { useEffect, useRef, useState } from 'react'
import type { Assistant } from '@textstack/shared'
import { ChapterDiscuss, type DiscussState } from './ChapterDiscuss'
import { AssistantLogo } from './AssistantLogo'

/**
 * #1885: "Discuss with your assistant" in the reader's bar, at any moment. A tap shares the chapter the reader is
 * in (the end-of-chapter flow, `onShare`), and a panel under the button shows that flow: sharing, then "Open the
 * chat" (a second tap, so no popup blocker eats the chat). Closes on Escape, a click outside, or a tap in the book
 * (the frame takes the focus: the window blurs). `onOpenChange` lets the reader keep its bars shown meanwhile.
 */
export function BarDiscuss({ label, title, state, onShare, onDismiss, onOpenChange, assistant = null }: {
  label: string
  /** #1938: the connected assistant whose logo the button shows; null: a neutral chat icon. */
  assistant?: Assistant | null
  title: string
  state: DiscussState | undefined
  onShare: () => void
  onDismiss: () => void
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpenState] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const setOpen = (next: boolean) => { setOpenState(next); onOpenChange?.(next) }

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    // The connect dialog is a portal outside this panel: a click or an Escape in it is its own, not "outside".
    const inDialog = (e: Event) => e.target instanceof Element && !!e.target.closest('[role="dialog"]')
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node) && !inDialog(e)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !inDialog(e)) close() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('blur', close) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const tap = () => {
    if (open) return setOpen(false)
    setOpen(true)
    // Shared already (or sharing): the panel shows where it is; else this tap is the share.
    if (!state || state.phase === 'failed') onShare()
  }

  return (
    <span className="assistant-menu" ref={root}>
      <button type="button" className="reader-top-bar__btn" onClick={tap} aria-expanded={open} aria-label={label} title={label}>
        <AssistantLogo assistant={assistant} />
      </button>
      {open && (
        <div className="assistant-menu__list assistant-menu__list--end reader-bar-discuss" role="group" aria-label={label}>
          <span className="assistant-menu__title">{title}</span>
          <ChapterDiscuss title={title} state={state} onShare={onShare} onDismiss={onDismiss} />
        </div>
      )}
    </span>
  )
}
