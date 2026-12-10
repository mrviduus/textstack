import { useEffect, useRef, useState } from 'react'
import { ChapterDiscuss, type DiscussState } from './ChapterDiscuss'

/**
 * #1885: "Discuss with your assistant" in the reader's bar, at any moment. A tap shares the chapter the reader is
 * in (the end-of-chapter flow, `onShare`), and a panel under the button shows that flow: sharing, then "Open the
 * chat" (a second tap, so no popup blocker eats the chat). Closes on Escape, a click outside, or a tap in the book
 * (the frame takes the focus: the window blurs). `onOpenChange` lets the reader keep its bars shown meanwhile.
 */
export function BarDiscuss({ label, title, state, onShare, onDismiss, onOpenChange }: {
  label: string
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
        {/* The ✦ of the book page's assistant button, drawn inline as the other bar icons: the icon font does not load offline. */}
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" />
        </svg>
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
