import { still } from '../../lib/motion'

// The `motion` skill, "Word card": the card grows out of the word and goes back into it, the same way and in the same time.

export const GROW_MS = 240
const FADE_MS = 140
type Rect = { x: number; y: number; w: number; h: number }

/** The word's middle, from the card's own corner (its `transform` aside). No word known: the middle of the card's bottom edge. */
const originOf = (card: HTMLElement, word: Rect | null) =>
  word ? `${word.x + word.w / 2 - card.offsetLeft}px ${word.y + word.h / 2 - card.offsetTop}px` : '50% 100%'

// `scale`, not `transform`: a card at the bottom is centred by its `transform`.
const play = (card: HTMLElement, origin: string, direction: PlaybackDirection) =>
  card.animate([{ opacity: 0, scale: '0.1', transformOrigin: origin }, { opacity: 1, scale: '1', transformOrigin: origin }],
    { duration: GROW_MS, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)', direction, fill: 'both' })

/** The card opens. A card that still leaves goes at once: one card on the screen. */
export function growOut(card: HTMLElement, word: Rect | null): Animation | null {
  card.parentElement?.querySelectorAll(':scope > .reader-card--leaving').forEach((c) => c.remove())
  if (!card.animate || still()) return null
  const a = play(card, originOf(card, word), 'normal')
  // Done: nothing of it stays on the card (a `fill` would hide a card that is `--away`).
  a.onfinish = () => a.cancel()
  return a
}

/**
 * The card closed: React takes it away, and a copy of it goes back into the word. The book never waits: the copy takes no
 * taps and nobody reads it aloud. `opening`: the card was still opening, so the copy starts from the shape on the screen.
 * `wordGone`: the word left its place (a page turn, a scroll): the copy only fades.
 */
export function goBack(card: HTMLElement, word: Rect | null, opening: Animation | null, wordGone: boolean) {
  const home = card.parentElement
  if (!home || !card.animate || still()) return
  const copy = card.cloneNode(true) as HTMLElement
  const origin = originOf(card, word)
  const at = opening?.playState === 'running' ? Number(opening.currentTime) : GROW_MS
  copy.classList.add('reader-card--leaving')
  copy.removeAttribute('role')
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  home.append(copy)
  copy.scrollTop = card.scrollTop
  const a = wordGone
    ? copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'both' })
    : play(copy, origin, 'reverse')
  if (!wordGone) a.currentTime = GROW_MS - at
  a.onfinish = () => copy.remove()
}
