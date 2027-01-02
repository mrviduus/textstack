import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { HIGHLIGHT_FILL } from '../../../../packages/reader/src/highlights.mjs'
import { useTranslation } from '../hooks/useTranslation'
import type { Dot, Jump } from './hooks/useMarkDots'

/** Dots nearer than this join into one. */
const JOIN_PX = 16
/** Half the slider's thumb: its middle goes from here to here before the end of the track, and so do the dots. */
export const THUMB_PX = 8
const JUMP_MS = 400

/** Where a book fraction is on the slider, 0 to 1: page 1 is its start, the last page its end. */
export const onBar = (fraction: number, pages: number) => (pages > 1 ? Math.min(1, (fraction * pages) / (pages - 1)) : 0)

/** Dots that stand together: `at` is the place of the first one on the bar, 0 to 1. */
export interface Group { at: number; dots: Dot[] }

/** The dots in groups on a bar `width` px wide. No group is nearer than `JOIN_PX` to the next one, so a book with many marks stays readable. */
export function groupDots(dots: Dot[], pages: number, width: number): Group[] {
  const groups: Group[] = []
  for (const dot of [...dots].sort((a, b) => a.fraction - b.fraction)) {
    const at = onBar(dot.fraction, pages)
    const last = groups[groups.length - 1]
    if (last && (at - last.at) * (width - 2 * THUMB_PX) < JOIN_PX) last.dots.push(dot)
    else groups.push({ at, dots: [dot] })
  }
  return groups
}

/** One colour for a group: its highlights' when they all have the same one and it holds no word. */
const fillOf = (dots: Dot[]) => (dots[0].color && dots.every((d) => d.color === dots[0].color) ? HIGHLIGHT_FILL[dots[0].color] : undefined)
const kindOf = (dots: Dot[]) => (dots.every((d) => d.color === null) ? ' mark-dot--word' : '')

/**
 * The dots on the slider. Drawn only: the slider takes the pointer (`PageBar`), so a drag can start on a dot. Not for a
 * screen reader: the Contents panel lists the same highlights and words.
 */
export function MarkDots({ groups, landed }: { groups: Group[]; landed: string | null }) {
  return (
    <span className="mark-dots" aria-hidden="true">
      {groups.map(({ at, dots }) => {
        const now = dots.some((d) => d.id === landed)
        return (
          // Keyed by what arrived: the pulse plays one time.
          <span key={`${dots[0].id}${now ? '-landed' : ''}`} data-testid="mark-dot"
            className={`mark-dot${kindOf(dots)}${dots.length > 1 ? ' mark-dot--many' : ''}${now ? ' mark-dot--landed' : ''}`}
            style={{ '--at': at, background: fillOf(dots) } as CSSProperties} />
        )
      })}
    </span>
  )
}

/** What a dot is: the phrase and its chapter. A group says how many it holds; opened, it lists them. */
export function MarkTip({ group, open, track, onGo }: { group: Group; open: boolean; track: RefObject<HTMLElement | null>; onGo: (dot: Dot) => void }) {
  const { t } = useTranslation()
  const tip = useRef<HTMLDivElement>(null)
  // Over its dot, inside the screen.
  useLayoutEffect(() => {
    const el = tip.current
    const bar = track.current?.getBoundingClientRect()
    if (!el || !bar) return
    const x = THUMB_PX + group.at * (bar.width - 2 * THUMB_PX) - el.offsetWidth / 2
    el.style.left = `${Math.max(8 - bar.left, Math.min(innerWidth - 8 - el.offsetWidth - bar.left, x))}px`
  })
  const { dots } = group
  const highlights = dots.filter((d) => d.color !== null).length
  const words = dots.length - highlights
  const count = [
    highlights && t(highlights === 1 ? 'reader.marks.highlight' : 'reader.marks.highlights', { count: highlights }),
    words && t(words === 1 ? 'reader.marks.word' : 'reader.marks.words', { count: words }),
  ].filter(Boolean).join(', ')
  return (
    <div ref={tip} className={`mark-tip${open ? ' mark-tip--open' : ''}`} role="group" aria-label={count} data-testid="mark-tip">
      {dots.length > 1 && <div className="mark-tip__count">{count}</div>}
      {(open || dots.length === 1) && (
        <ul>
          {dots.map((d) => (
            // The book's text and the reader's words: React text only.
            <li key={d.id}>
              <button type="button" className="mark-tip__mark" onClick={() => onGo(d)}>
                <span className="mark-tip__text">{d.text}</span>
                {d.chapter && <span className="mark-tip__chapter">{d.chapter}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A dot jumps from the end of its words to its place on the bar (or on the thin line, with the bars hidden). Over everything, and it takes no tap. */
export function MarkJump({ jump, to, onLand }: { jump: Jump; to: () => { x: number; y: number } | null; onLand: () => void }) {
  const across = useRef<HTMLSpanElement>(null)
  const down = useRef<HTMLSpanElement>(null)
  const land = useRef(onLand)
  land.current = onLand
  useEffect(() => {
    const end = to()
    const { from } = jump
    if (!end || !across.current?.animate || !down.current) return land.current()
    across.current.animate([{ transform: `translateX(${from.x}px)` }, { transform: `translateX(${end.x}px)` }], { duration: JUMP_MS, easing: 'cubic-bezier(0.3, 0.1, 0.4, 1)', fill: 'both' })
    // Up a little first, then down: with the move across, an arc.
    const fall = down.current.animate([
      { transform: `translateY(${from.y}px) scale(0.4)`, easing: 'ease-out' },
      { transform: `translateY(${from.y - 18}px) scale(1)`, offset: 0.3, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' },
      { transform: `translateY(${end.y}px) scale(1)` },
    ], { duration: JUMP_MS, fill: 'both' })
    fall.onfinish = () => land.current()
    return () => { fall.onfinish = null }
  }, [])
  return (
    <span ref={across} className="mark-jump" aria-hidden="true" data-testid="mark-jump">
      <span ref={down}><span className={`mark-dot${kindOf([jump.dot])}`} style={{ background: fillOf([jump.dot]) }} /></span>
    </span>
  )
}
