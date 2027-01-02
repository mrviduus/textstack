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
/** A tap that ended a wave is at work: no second wave. */
let passing = false

/** While a wave runs, the page is a picture and `<html>` takes every tap. The tap ends the wave and goes to what is under it. */
function passTap(e: MouseEvent) {
  if (!running || e.target !== document.documentElement) return
  const { clientX, clientY } = e
  const { wave } = running
  wave.skipTransition()
  const pass = () => {
    const hit = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('a, button, input, select, textarea, label, summary')
    passing = true
    hit?.focus({ preventScroll: true })
    hit?.click()
    passing = false
  }
  wave.finished.then(pass, pass)
}

/**
 * `change` sets the new theme. It spreads from `from` over the screen: the new theme inside the edge, the old one outside
 * the crest, and the crest is the green behind both (controls.css). No View Transitions, reduced motion, or a second tap
 * while a wave runs: the theme changes at once. Any other tap ends the wave too, and does its work.
 */
export function themeWave(from: Element, change: () => void) {
  if (running || passing || !document.startViewTransition || still()) {
    // The browser may not have made the first change yet. It comes first, so the last tap wins.
    running?.apply()
    running?.wave.skipTransition()
    change()
    return
  }
  const box = from.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 40
  let applied = false
  const apply = () => {
    if (applied) return
    applied = true
    change()
  }
  const wave = document.startViewTransition(apply)
  running = { wave, apply }
  addEventListener('click', passTap, true)
  const done = () => {
    if (running?.wave !== wave) return
    running = null
    removeEventListener('click', passTap, true)
  }
  wave.finished.then(done, done)
  wave.ready.then(() => {
    const steps = Array.from({ length: STEPS }, (_, i) => i / (STEPS - 1))
    const play = (layer: string, clip: (p: number) => string) => document.documentElement.animate(
      steps.map((p) => ({ clipPath: clip(p) })),
      { duration: MS, easing: 'cubic-bezier(0.4, 0.1, 0.5, 0.95)', fill: 'both', pseudoElement: `::view-transition-${layer}(root)` },
    )
    play('new', (p) => `polygon(${edge(x, y, p * far, p)})`)
    play('old', (p) => `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${edge(x, y, p * far + Math.min(CREST, p * 400), p)}, 0 0)`)
  }, () => { /* skipped: the theme is there already */ })
}
