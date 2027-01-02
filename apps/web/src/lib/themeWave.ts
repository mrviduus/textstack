import { still } from './motion'

const MS = 900
/** The green crest in front of the new theme. */
const CREST = 34
const POINTS = 90
const STEPS = 24

/** The uneven edge at radius `r`: three slow ripples that move while it grows. */
function edge(x: number, y: number, r: number, p: number) {
  const height = Math.min(26, r * 0.14)
  return Array.from({ length: POINTS + 1 }, (_, i) => {
    const a = (i / POINTS) * 2 * Math.PI
    const k = Math.max(0, r + height * (0.5 * Math.sin(3 * a + 5 * p) + 0.3 * Math.sin(7 * a - 8 * p) + 0.2 * Math.sin(12 * a + 11 * p)))
    return `${(x + k * Math.cos(a)).toFixed(1)}px ${(y + k * Math.sin(a)).toFixed(1)}px`
  }).join(', ')
}

let running: { wave: ViewTransition; apply: () => void } | null = null
export const themeWaveRuns = () => running !== null

/**
 * `change` sets the new theme. It spreads from `from` over the screen: the new theme inside the edge, the old one outside
 * the crest, and the crest is the green behind both (controls.css). No View Transitions, reduced motion, or a second tap
 * while a wave runs: the theme changes at once.
 */
export function themeWave(from: Element, change: () => void) {
  if (running || !document.startViewTransition || still()) {
    // The browser may not have made the first change yet. It comes first, so the last tap wins.
    running?.apply()
    running?.wave.skipTransition()
    change()
    return
  }
  const box = from.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const w = innerWidth
  const h = innerHeight
  const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 40
  let applied = false
  const apply = () => {
    if (applied) return
    applied = true
    change()
  }
  const wave = document.startViewTransition(apply)
  running = { wave, apply }
  const done = () => { if (running?.wave === wave) running = null }
  wave.finished.then(done, done)
  wave.ready.then(() => {
    const steps = Array.from({ length: STEPS }, (_, i) => i / (STEPS - 1))
    const play = (layer: string, clip: (p: number) => string) => document.documentElement.animate(
      steps.map((p) => ({ clipPath: clip(p) })),
      { duration: MS, easing: 'cubic-bezier(0.4, 0.1, 0.5, 0.95)', fill: 'both', pseudoElement: `::view-transition-${layer}(root)` },
    )
    play('new', (p) => `polygon(${edge(x, y, p * far, p)})`)
    play('old', (p) => `polygon(evenodd, 0 0, ${w}px 0, ${w}px ${h}px, 0 ${h}px, 0 0, ${edge(x, y, p * far + Math.min(CREST, p * 400), p)}, 0 0)`)
  }, () => { /* skipped: the theme is there already */ })
}
