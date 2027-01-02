import { useLayoutEffect, useRef } from 'react'
import { still } from '../lib/motion'

/** The thumb's width and height on its way (skill `motion`, "Switch"); the way itself is a CSS transition, so a second tap turns it back. */
const SHAPE = [
  { offset: 0.28, scale: '1.3 0.82' },
  { offset: 0.45, scale: '1.24 0.86' },
  { offset: 0.6, scale: '0.78 1.14' },
  { offset: 0.8, scale: '1.05 0.97' },
  { offset: 1, scale: '1 1' },
]

/** The look of every switch (controls.css). The button around it has the role, the name and the state. */
export function SwitchTrack({ on }: { on: boolean }) {
  const thumb = useRef<HTMLSpanElement>(null)
  const was = useRef(on)
  useLayoutEffect(() => {
    const el = thumb.current
    if (was.current === on) return
    was.current = on
    if (!el?.animate || still()) return
    // From the shape it has now: a tap in the middle does not jump.
    const now = getComputedStyle(el).scale
    for (const a of el.getAnimations()) if (a.id === 'shape') a.cancel()
    el.animate([{ offset: 0, scale: now && now !== 'none' ? now : '1 1' }, ...SHAPE], { duration: 460, id: 'shape' })
  }, [on])
  return (
    <span className={`switch-track${on ? ' switch-track--on' : ''}`} aria-hidden="true">
      <span ref={thumb} className="switch-track__thumb" />
    </span>
  )
}
