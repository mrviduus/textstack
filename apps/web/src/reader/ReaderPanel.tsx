import { useEffect, useRef, type ReactNode } from 'react'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { platform } from '../platform'

interface Props {
  open: boolean
  onClose: () => void
  /** The dialog's name. */
  label: string
  /** The side drawer's class (reader.css). */
  className: string
  /** After the trap's own focus (the first control), focus goes to the first match of this selector, if any. */
  focus?: string
  testId?: string
  /** A function: nothing is built while the panel is closed. */
  children: () => ReactNode
}

/**
 * A reader panel (contents, search, settings) on a wide screen: the side drawer (reader.css). A phone has the side
 * menu in place of it (`ReaderSide`). A dialog that holds the focus
 * and closes on Escape and the Back key. It stays mounted while closed, so closing gives focus back.
 */
export function ReaderPanel({ open, onClose, label, className, focus, testId, children }: Props) {
  const container = useFocusTrap(open)
  useEffect(() => { if (open && focus) container.current?.querySelector<HTMLElement>(focus)?.focus() }, [open])
  // The Android Back key closes the drawer too (a wide screen in the app).
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => (open ? platform.onBackButton(() => close.current()) : undefined), [open])
  if (!open) return null
  return (
    <>
      <div className="reader-drawer-backdrop" onClick={onClose} />
      <div
        className={className}
        ref={container}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        // The reader's own keys (arrows, Space, Esc: the bars) stay out of the dialog; Tab goes on to the focus trap.
        onKeyDown={(e) => {
          if (e.key !== 'Tab') e.stopPropagation()
          if (e.key === 'Escape') onClose()
        }}
      >
        {children()}
      </div>
    </>
  )
}
