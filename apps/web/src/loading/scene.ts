/**
 * The loading scene: the mark in the middle, its satellite on the orbit, and a light on the edge of the screen that
 * follows the satellite. One scene for the whole app, in the page itself and not in React: the Android app shows it before
 * React loads (`boot.ts`), and a book that opens then takes the same scene. The motion runs on the browser's compositor
 * (transform and opacity only), so a busy main thread does not stop it. When the scene ends, its element leaves the page.
 */
import { still } from '../lib/motion'

/** One turn of the satellite. */
export const TURN_MS = 1500
/** A book that opens faster shows no scene. */
export const LATE_MS = 300
const FINISH_MS = 700
/** A scene that was on the screen for less time only fades: no finish. */
const SHORT_MS = 500
const FADE_MS = 150
/** scene.css: the start icon of the system fades. */
const SPLASH_MS = 260

const TILT = -35
const STEPS = 72
const EDGES = ['top', 'right', 'bottom', 'left'] as const
type Edge = (typeof EDGES)[number]

// The shapes are those of tools/brand/odyssey.svg (scene.test.ts compares them). The satellite is an element of its own:
// a part of an SVG does not move on the compositor.
export const MARK = '<svg viewBox="-52 -52 104 104" width="104" height="104" stroke="currentColor" fill="none" aria-hidden="true"><circle r="29.333" stroke-width="2"/><circle r="48" stroke-width="1.067" opacity=".35"/><ellipse rx="60" ry="18.667" transform="rotate(-35)" stroke-width="2.667"/><circle r="6" fill="currentColor"/></svg>'
const SATELLITE = '<div class="loading-scene__orbit"><div class="loading-scene__satellite"></div></div>'

interface Scene {
  el: HTMLElement
  since: number
  /** The first start after the install: one full turn, if no tap comes. */
  wholeTurn: boolean
  book: boolean
  /** The finish runs, or waits for the turn. */
  ending: boolean
  timers: number[]
}
/** On `window`: `boot.ts` is a script of its own, and the app takes its scene. */
declare global { interface Window { __loadingScene?: Scene | null } }

const current = () => window.__loadingScene ?? null
const rad = (deg: number) => (deg * Math.PI) / 180
const part = (scene: Scene, name: string) => scene.el.querySelector<HTMLElement>(`.loading-scene__${name}`)!

/** The satellite on the orbit: bigger in front (the lower half), smaller behind. It starts where the still mark has it. */
function orbit(): Keyframe[] {
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const a = rad((i / STEPS) * 360)
    const [x, y] = [60 * Math.cos(a), 18.667 * Math.sin(a)]
    const [cos, sin] = [Math.cos(rad(TILT)), Math.sin(rad(TILT))]
    return { transform: `translate(${(x * cos - y * sin).toFixed(2)}px, ${(x * sin + y * cos).toFixed(2)}px) scale(${(1 + 0.25 * Math.sin(a)).toFixed(3)})` }
  })
}

/** The light of one edge: where the line from the middle through the satellite meets that edge. In vw and vh, so a turn of the screen needs no new keyframes. */
function light(edge: Edge): Keyframe[] {
  const faces = { right: 0, bottom: 90, left: 180, top: 270 }[edge]
  const side = edge === 'left' || edge === 'right'
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    // −180…180 from the direction that the edge faces.
    const off = ((((i / STEPS) * 360 + TILT - faces) % 360) + 540) % 360 - 180
    const near = Math.abs(off) <= 80
    const along = Math.tan(rad(Math.max(-80, Math.min(80, off)))) * (edge === 'bottom' || edge === 'left' ? -50 : 50)
    return {
      transform: side ? `translateY(${along.toFixed(1)}vw)` : `translateX(${along.toFixed(1)}vh)`,
      opacity: near ? 1 : 0,
    }
  })
}

/** Shows the scene, or takes the one that is there. `splash`: it starts as the system's start icon. */
export function showScene({ book = false, splash = false, wholeTurn = false } = {}) {
  const there = current()
  if (there) {
    // An ending scene keeps its end: what comes now is a new wait.
    if (there.ending) remove(there)
    else {
      if (book) asBook(there)
      return
    }
  }
  const el = document.createElement('div')
  el.className = `loading-scene${splash ? '' : ' loading-scene--late'}`
  el.innerHTML = `<div class="loading-scene__bg"></div>${EDGES.map((e) => `<div class="loading-scene__edge loading-scene__edge--${e}"><div class="loading-scene__light"></div></div>`).join('')}`
    + `<div class="loading-scene__mark">${MARK}${SATELLITE}</div>${splash ? `<div class="loading-scene__splash">${MARK}${SATELLITE}</div>` : ''}<p class="loading-scene__text" role="status"></p>`
  const scene: Scene = { el, since: performance.now(), wholeTurn: wholeTurn && !still(), book: false, ending: false, timers: [] }
  window.__loadingScene = scene
  if (book) asBook(scene)
  // A tap ends what only the eye waits for: the whole turn, or the finish.
  el.addEventListener('click', () => {
    if (scene.ending) remove(scene)
    else scene.wholeTurn = false
  })
  document.body.append(el)
  if (!still() && typeof el.animate === 'function') {
    const turn = { duration: TURN_MS, iterations: Infinity }
    for (const s of el.querySelectorAll('.loading-scene__satellite')) s.animate(orbit(), turn)
    // The still mark has the satellite a bit inside the orbit's tip (53.6 of 60).
    for (const o of el.querySelectorAll('.loading-scene__orbit')) o.animate([{ transform: 'scale(0.894)' }, { transform: 'none' }], { duration: 300, easing: 'ease-out' })
    for (const e of EDGES) el.querySelector(`.loading-scene__edge--${e} .loading-scene__light`)!.animate(light(e), turn)
  }
}

function asBook(scene: Scene) {
  scene.book = true
  // The start's own end does not end the book's wait.
  for (const t of scene.timers.splice(0)) clearTimeout(t)
  scene.wholeTurn = false
  scene.el.classList.add('loading-scene--book')
  document.documentElement.classList.add('loading-book')
}

/** A scene that waits. One that ends is none: a new wait starts from the beginning. */
export const sceneRuns = () => current()?.ending === false

/** The app's first screen is there. A book that took the scene ends it by itself. */
export function appReady() {
  const scene = current()
  if (scene && !scene.book) finishScene()
}

/** The line under the mark. `percent` is for the eye: a screen reader hears the title once. */
export function sceneText(text: string, percent: number | null = null) {
  const scene = current()
  if (!scene) return
  const p = part(scene, 'text')
  if (p.firstChild?.nodeValue !== text) p.textContent = text
  p.querySelector('span')?.remove()
  if (percent === null) return
  const span = document.createElement('span')
  span.setAttribute('aria-hidden', 'true')
  span.textContent = ` ${percent}%`
  p.append(span)
}

/** The content is ready: the light closes into a ring, the mark fades, then the ring fades and the content appears. */
export function finishScene() {
  const scene = current()
  if (!scene || scene.ending) return
  const shown = performance.now() - scene.since
  if (scene.wholeTurn && shown < TURN_MS) {
    // Looked at again and not one long timer: a tap ends the wait.
    scene.timers.push(window.setTimeout(finishScene, Math.min(50, TURN_MS - shown)))
    return
  }
  scene.ending = true
  const { el } = scene
  if (still() || typeof el.animate !== 'function') return remove(scene)
  const out = (node: Element, delay: number, duration: number) => node.animate([{ opacity: 1 }, { opacity: 0 }], { delay, duration, fill: 'both' })
  if (shown < SHORT_MS) {
    // The mark goes first: it and the content are never on the screen together.
    for (const n of el.children) if (!n.matches('.loading-scene__bg, .loading-scene__splash')) out(n, 0, FADE_MS / 2)
    const clear = part(scene, 'splash') ? Math.max(FADE_MS / 2, SPLASH_MS - shown) : FADE_MS / 2
    out(part(scene, 'bg'), clear, FADE_MS / 2)
    scene.timers.push(window.setTimeout(() => remove(scene), clear + FADE_MS / 2))
    return
  }
  // Its fade is over, or it still waits for the system's icon (boot.ts): it must not stay over the content.
  part(scene, 'splash')?.remove()
  ring(scene)
  out(part(scene, 'mark'), 120, 260)
  out(part(scene, 'text'), 0, 200)
  out(part(scene, 'bg'), 400, FINISH_MS - 400)
  for (const edge of el.querySelectorAll('.loading-scene__edge')) out(edge, 400, FINISH_MS - 400)
  scene.timers.push(window.setTimeout(() => remove(scene), FINISH_MS))
}

/** From the light, the two ends of the line run along the edges and meet on the other side. */
function ring({ el, since }: Scene) {
  const at = ((performance.now() - since) / TURN_MS) * 360 + TILT
  const [w, h] = [el.clientWidth, el.clientHeight]
  const [cos, sin] = [Math.cos(rad(at)), Math.sin(rad(at))]
  const onSide = Math.abs(cos) * h > Math.abs(sin) * w
  const first = EDGES.indexOf(onSide ? (cos > 0 ? 'right' : 'left') : sin > 0 ? 'bottom' : 'top')
  /** Where on that edge, 0–1 from its left or top. */
  const place = onSide ? 0.5 + ((sin / Math.abs(cos)) * w) / 2 / h : 0.5 + ((cos / Math.abs(sin)) * h) / 2 / w
  const bar = (index: number, origin: number, delay: number, duration: number, half?: 0 | 1) => {
    const edge = EDGES[(first + index) % 4]
    const across = edge === 'top' || edge === 'bottom'
    const b = document.createElement('div')
    b.className = 'loading-scene__bar'
    if (half !== undefined) b.style[across ? (half ? 'left' : 'right') : half ? 'top' : 'bottom'] = '50%'
    b.style.transformOrigin = across ? `${origin * 100}% 0` : `0 ${origin * 100}%`
    el.querySelector(`.loading-scene__edge--${edge}`)!.append(b)
    b.animate([{ transform: across ? 'scaleX(0)' : 'scaleY(0)' }, { transform: 'none' }], { delay, duration, fill: 'both', easing: 'linear' })
  }
  bar(0, place, 0, 130)
  // The edges beside it start at the corner they share with it.
  const atEnd = EDGES[first] === 'right' || EDGES[first] === 'bottom' ? 1 : 0
  bar(1, atEnd, 130, 130)
  bar(3, atEnd, 130, 130)
  bar(2, 0, 260, 90, 0)
  bar(2, 1, 260, 90, 1)
}

/** No more waiting, and nothing to celebrate: an error, or the reader left. */
export function stopScene() {
  const scene = current()
  if (scene) remove(scene)
}

function remove(scene: Scene) {
  for (const t of scene.timers) clearTimeout(t)
  scene.el.remove()
  if (current() !== scene) return
  window.__loadingScene = null
  document.documentElement.classList.remove('loading-book')
}
