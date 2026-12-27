import { useEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { useTranslation } from '../../hooks/useTranslation'

/** The six things a reader and their assistant share, in the order of the headline, clockwise from the top. */
const NODES = [
  { key: 'read', angle: -90 },
  { key: 'discuss', angle: -30 },
  { key: 'remember', angle: 30 },
  { key: 'reflect', angle: 90 },
  { key: 'learn', angle: 150 },
  { key: 'discover', angle: 210 },
].map(({ key, angle }) => {
  const x = Math.round(Math.cos((angle * Math.PI) / 180) * 1000) / 1000
  const y = Math.round(Math.sin((angle * Math.PI) / 180) * 1000) / 1000
  return { key, x, y, side: `${y < 0 ? 'up' : 'down'}${x > 0 ? ' home-map__node--right' : x < 0 ? ' home-map__node--left' : ''}` }
})

/** The SVG is 300 units wide with TextStack at 0,0. The ring is 100 units; CSS says how large that is (`--r`). */
const SIZE = 300
const R = 100
const INNER = 66
/** A star answers the pointer from this far. Two stars are 100 units apart. */
const REACH = 80
/** The part of the way to the pointer that a star moves. At most 5 units: less than its label's distance. */
const PULL = 0.25
/** How slowly a star moves: the time for about two thirds of the way. */
const EASE_MS = 140

const REST = NODES.map(n => ({ x: n.x * R, y: n.y * R }))
const outline = (points: { x: number; y: number }[]) => points.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')

/**
 * The constellation answers the visitor: a mouse, a tap or the keyboard. It writes to the DOM, not to the React
 * state, so an interaction renders nothing. No listener stops an event, and a touch that scrolls changes nothing.
 * The frames run only while a star moves.
 */
function useConstellation(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const stage = ref.current
    const svg = stage?.querySelector('svg')
    if (!stage || !svg) return
    const nodes = [...stage.querySelectorAll('li')]
    const buttons = [...stage.querySelectorAll('button')]
    const stars = [...svg.querySelectorAll('g')]
    const shape = svg.querySelector('polygon')
    const now = REST.map(p => ({ ...p }))
    let goal = REST
    let frame = 0
    let last = 0

    const draw = (time: number) => {
      const step = 1 - Math.exp(-Math.min(time - last, 50) / EASE_MS)
      last = time
      let moving = false
      now.forEach((p, i) => {
        const dx = goal[i].x - p.x
        const dy = goal[i].y - p.y
        const far = Math.hypot(dx, dy) > 0.05
        moving ||= far
        p.x = far ? p.x + dx * step : goal[i].x
        p.y = far ? p.y + dy * step : goal[i].y
        const [line, ...circles] = stars[i].children
        line.setAttribute('x2', p.x.toFixed(2))
        line.setAttribute('y2', p.y.toFixed(2))
        for (const circle of circles) {
          circle.setAttribute('cx', p.x.toFixed(2))
          circle.setAttribute('cy', p.y.toFixed(2))
        }
      })
      shape?.setAttribute('points', outline(now))
      frame = moving ? requestAnimationFrame(draw) : 0
    }
    const moveTo = (points: typeof REST) => {
      goal = points
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(draw)
    }

    const light = (active: number) => {
      stage.toggleAttribute('data-on', active >= 0)
      nodes.forEach((node, i) => node.toggleAttribute('data-on', i === active))
      stars.forEach((star, i) => star.toggleAttribute('data-on', i === active))
    }
    /** The node that has the keyboard focus. A click also gives focus, but it does not count here. */
    const focused = () => buttons.findIndex(b => b.matches(':focus-visible'))
    const buttonOf = (target: EventTarget | null) => buttons.findIndex(b => b.contains(target as Node | null))
    /** The pointer in the units of the SVG. */
    const pointer = (e: MouseEvent) => {
      const box = svg.getBoundingClientRect()
      const scale = SIZE / (box.width || SIZE)
      return { x: (e.clientX - box.x - box.width / 2) * scale, y: (e.clientY - box.y - box.height / 2) * scale }
    }
    /** The node of the label under the pointer, or the closest star in reach. */
    const pick = (e: MouseEvent, at: { x: number; y: number }) => {
      const button = buttonOf(e.target)
      if (button >= 0) return button
      const distances = REST.map(p => Math.hypot(at.x - p.x, at.y - p.y))
      const closest = Math.min(...distances)
      return closest < REACH ? distances.indexOf(closest) : -1
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const at = pointer(e)
      const node = pick(e, at)
      light(node < 0 ? focused() : node)
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      moveTo(REST.map(p => {
        const dx = at.x - p.x
        const dy = at.y - p.y
        const pull = PULL * Math.max(0, 1 - Math.hypot(dx, dy) / REACH)
        return { x: p.x + dx * pull, y: p.y + dy * pull }
      }))
    }
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      light(focused())
      moveTo(REST)
    }
    // A tap. Safari on iOS gives a tapped button no focus, so the click does the work.
    const onClick = (e: MouseEvent) => light(pick(e, pointer(e)))
    const onFocus = () => light(focused())
    const onBlur = (e: FocusEvent) => { if (buttonOf(e.relatedTarget) < 0) light(-1) }

    const listeners = new AbortController()
    const options = { passive: true, signal: listeners.signal }
    stage.addEventListener('pointermove', onMove, options)
    stage.addEventListener('pointerleave', onLeave, options)
    stage.addEventListener('click', onClick, options)
    stage.addEventListener('focusin', onFocus, options)
    stage.addEventListener('focusout', onBlur, options)
    return () => {
      listeners.abort()
      cancelAnimationFrame(frame)
    }
  }, [ref])
}

/** The six things as a constellation around TextStack: calm at rest, and it answers the visitor. */
export function AssistantMap() {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)
  useConstellation(ref)

  return (
    <section className="home-band" aria-labelledby="home-map-heading">
      <div className="home-section home-map">
        <div className="home-map__copy">
          <h2 className="home-heading" id="home-map-heading">{t('home.map.heading')}</h2>
          <p>{t('home.map.text')}</p>
          <p>{t('home.map.caption')}</p>
          <p className="home-map__works">{t('home.map.worksWith')}</p>
        </div>

        <div ref={ref} className="home-map__stage">
          <svg className="home-map__svg" viewBox={`${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`} aria-hidden="true">
            <circle className="home-map__ring" r={R} />
            <circle className="home-map__ring" r={INNER} strokeDasharray="2 7" />
            <polygon className="home-map__line" points={outline(REST)} />
            {NODES.map(n => (
              <g key={n.key} className="home-map__star">
                <line x1={n.x * INNER} y1={n.y * INNER} x2={n.x * R} y2={n.y * R} />
                <circle className="home-map__halo" cx={n.x * R} cy={n.y * R} r={11} />
                <circle className="home-map__dot" cx={n.x * R} cy={n.y * R} r={3.6} />
              </g>
            ))}
          </svg>

          <p className="home-map__center">
            {t('home.map.center')} <span className="home-map__sub">{t('home.map.centerSub')}</span>
          </p>

          <ul className="home-map__list">
            {NODES.map(n => (
              <li key={n.key} className={`home-map__node home-map__node--${n.side}`} style={{ '--x': n.x, '--y': n.y } as CSSProperties}>
                <button type="button" className="home-map__label" aria-describedby={`home-map-${n.key}`}>
                  <strong>{t(`home.map.${n.key}`)}</strong> <span className="home-map__sub">{t(`home.map.${n.key}Sub`)}</span>
                </button>
                <p className="home-map__text" id={`home-map-${n.key}`}>{t(`home.map.${n.key}Text`)}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
