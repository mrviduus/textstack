import type { ReactNode } from 'react'
import { still } from '../lib/motion'

// The icons of the reader's side menu: one set, 24 px, a line of 1.75, round ends. `.f` fills when its section is open.
// `.m` (and `.k`) is the part that answers a tap.

export type SideIconName = 'contents' | 'words' | 'highlights' | 'bookmarks' | 'notes' | 'search' | 'settings' | 'feedback' | 'discuss'

const SHAPES: Record<SideIconName, ReactNode> = {
  contents: <><path className="f" d="M12 6.5C10 4.8 7 4.4 3.5 4.8v13.4c3.5-.4 6.5 0 8.5 1.8 2-1.8 5-2.2 8.5-1.8V4.8C17 4.4 14 4.8 12 6.5z" /><path d="M12 6.5V20" /><path className="m" d="M12 6.5c2-1.7 5-2.1 8.5-1.7v13.4c-3.5-.4-6.5 0-8.5 1.8" /></>,
  words: <g className="m"><rect className="f" x="3" y="5" width="18" height="14" rx="3" /><path d="M6.5 15l2.6-6.5 2.6 6.5M7.4 13h3.4" /><circle cx="15.3" cy="13" r="2" /><path d="M17.3 11v4" /></g>,
  highlights: <><path className="f" d="M9 13.5L16.5 4.5l3.5 3-7.5 9-4.3 1z" /><path d="M9 13.5l3.5 3" /><path className="m" pathLength="1" d="M4 21h15" /></>,
  bookmarks: <path className="f m" d="M6.5 3.5h11a1 1 0 011 1V20.5L12 16l-6.5 4.5v-16a1 1 0 011-1z" />,
  notes: <><path className="f" d="M19 12v6.5a2 2 0 01-2 2H6a2 2 0 01-2-2v-12a2 2 0 012-2h6" /><path d="M8 16h5" /><path className="m" d="M17.8 3.5l2.7 2.7-7.3 7.3-3.5.8.8-3.5z" /></>,
  search: <g className="m"><circle className="f" cx="10.5" cy="10.5" r="6.5" /><path d="M15.3 15.3L20.5 20.5" /></g>,
  settings: <><path d="M3.5 7.5h17M3.5 16.5h17" /><circle className="k f knob" cx="9" cy="7.5" r="2.6" /><circle className="m f knob" cx="15" cy="16.5" r="2.6" /></>,
  feedback: <><path className="f" d="M5.5 4h13a2 2 0 012 2v9a2 2 0 01-2 2H11l-4.5 3.800V17h-1a2 2 0 01-2-2V6a2 2 0 012-2z" /><path className="m" d="M12 13.7s-3.2-1.9-3.2-4a1.7 1.7 0 013.2-.8 1.7 1.7 0 013.2.8c0 2.1-3.2 4-3.2 4z" /></>,
  discuss: <><path className="f" d="M20.5 11.5c0 4.1-3.8 7.3-8.5 7.3-1 0-2-.1-2.9-.4L4.5 20.500l1.2-3.900c-1.4-1.3-2.2-3.1-2.2-5.1 0-4.1 3.8-7.3 8.5-7.300s8.5 3.2 8.5 7.300z" /><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" /></>,
}

export function SideIcon({ name, size = 26 }: { name: SideIconName; size?: number }) {
  return (
    <svg className={`side-icon side-icon--${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SHAPES[name]}
    </svg>
  )
}

const ANSWERS: Partial<Record<SideIconName, [Keyframe[], number]>> = {
  contents: [[{ transform: 'scaleX(1)' }, { transform: 'scaleX(-1)' }, { transform: 'scaleX(1)' }], 200],
  words: [[{ transform: 'rotate(0)' }, { transform: 'rotate(-12deg)' }, { transform: 'rotate(4deg)' }, { transform: 'rotate(0)' }], 200],
  highlights: [[{ strokeDasharray: '1 2', strokeDashoffset: 1.1 }, { strokeDasharray: '1 2', strokeDashoffset: 0 }], 200],
  bookmarks: [[{ transform: 'translateY(-6px)' }, { transform: 'translateY(1px)' }, { transform: 'none' }], 200],
  notes: [[{ transform: 'none' }, { transform: 'translate(-3px, 3px)' }, { transform: 'translate(1px, 2px)' }, { transform: 'none' }], 200],
  search: [[{ transform: 'none' }, { transform: 'translate(-2px, -2px)' }, { transform: 'translate(2px, -2px)' }, { transform: 'none' }], 200],
  settings: [[{ transform: 'none' }, { transform: 'translateX(-7px)' }, { transform: 'none' }], 200],
  feedback: [[{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(0.92)' }, { transform: 'scale(1)' }], 200],
}

/** A tap on an icon: its own small move. The section opens at once and does not wait for it. */
export function answerTap(button: Element, name: SideIconName) {
  const answer = ANSWERS[name]
  const part = button.querySelector('.m')
  if (!answer || !part?.animate || still()) return
  part.animate(answer[0], { duration: answer[1], easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)' })
  button.querySelector('.k')?.animate([{ transform: 'none' }, { transform: 'translateX(7px)' }, { transform: 'none' }], answer[1])
}

/** Something new is behind this icon: it squats, stretches up, squashes on the ground and settles. One time for each opening of the menu. */
export function hop(button: Element, delay: number) {
  const icon = button.querySelector('svg')
  if (!icon?.animate || still()) return
  icon.animate([
    { transform: 'none' },
    { transform: 'scale(1.16, 0.8)', offset: 0.18, easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
    { transform: 'translateY(-10px) scale(0.9, 1.16)', offset: 0.46, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)' },
    { transform: 'scale(1.18, 0.8)', offset: 0.7, easing: 'ease-out' },
    { transform: 'scale(0.96, 1.05)', offset: 0.86 },
    { transform: 'none' },
  ].map((k) => ({ ...k, transformOrigin: '50% 100%' })), { duration: 420, delay })
}
