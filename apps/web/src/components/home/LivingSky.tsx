import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from '../../hooks/useTranslation'

/** The stars: 12 groups of 7, and each group twinkles in its own time. A fixed seed gives the same sky at each visit. */
const STARS = (() => {
  let seed = 91
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 12 }, () => ({
    style: { animationDuration: `${(6 + random() * 10).toFixed(1)}s`, animationDelay: `${(-random() * 15).toFixed(1)}s` },
    stars: Array.from({ length: 7 }, () => ({
      cx: Math.round(5 + random() * 630), cy: Math.round(6 + random() * 448), r: +(0.45 + random() * 1.3).toFixed(1),
    })),
  }))
})()

/** Each constellation is a line through its points, `[x, y, radius of the star]`. */
const CONSTELLATIONS = [
  { delay: 0, points: [[34, 135, 2], [85, 95, 3], [132, 131, 2], [118, 184, 2.3], [85, 95, 0]] },
  { delay: -7, points: [[465, 67, 2], [521, 43, 2.8], [576, 91, 2], [554, 147, 2.5], [604, 178, 1.7]] },
  { delay: -3, points: [[56, 365, 2], [115, 318, 2.8], [169, 342, 1.8], [194, 395, 2]] },
  { delay: -11, points: [[462, 356, 2], [512, 310, 2.5], [554, 348, 2], [618, 325, 1.8]] },
]

/** A touch is short: the light stays this long after the finger leaves. */
const TOUCH_GLOW_MS = 900

/**
 * The light that follows the pointer over the hero. It writes to the DOM, not to the React state, so a pointer move
 * renders nothing. The listeners are passive: links, buttons and scrolling work as before.
 */
function useSkyLight(sky: RefObject<SVGSVGElement | null>) {
  useEffect(() => {
    const svg = sky.current
    const hero = svg?.closest('section')
    const lit = svg?.querySelector<SVGGElement>('.sky__lit')
    const light = svg?.querySelector<SVGCircleElement>('.sky__light')
    if (!svg || !hero || !lit || !light) return
    let timer = 0

    const follow = (e: PointerEvent) => {
      const matrix = svg.getScreenCTM()
      if (!matrix) return
      clearTimeout(timer)
      const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
      light.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
      if (lit.hasAttribute('data-on')) return
      // The light starts at the pointer. Without this read, it slides there from its last place.
      void getComputedStyle(light).transform
      lit.setAttribute('data-on', '')
    }
    const fade = (e: PointerEvent) => {
      clearTimeout(timer)
      timer = window.setTimeout(() => lit.removeAttribute('data-on'), e.pointerType === 'mouse' ? 0 : TOUCH_GLOW_MS)
    }

    const events = [['pointerdown', follow], ['pointermove', follow], ['pointerleave', fade], ['pointercancel', fade]] as const
    events.forEach(([name, run]) => hero.addEventListener(name, run, { passive: true }))
    return () => {
      clearTimeout(timer)
      events.forEach(([name, run]) => hero.removeEventListener(name, run))
    }
  }, [sky])
}

/**
 * The sky of the landing page: the orbits of the Odyssey mark among stars and constellations. All motion is CSS
 * (styles/home.css), so one class stops it: when the reader pauses it, and when the sky is off the screen.
 * With reduced motion, the CSS starts no motion and hides the button.
 *
 * Near the pointer the sky is brighter: `.sky__lit` is a second, brighter copy of the stars and the lines, and its
 * mask shows only the part under the light.
 */
export function LivingSky() {
  const { t } = useTranslation()
  const ref = useRef<SVGSVGElement>(null)
  const [paused, setPaused] = useState(false)
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => setVisible(entries[entries.length - 1].isIntersecting))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  useSkyLight(ref)

  return (
    <>
      <svg ref={ref} className={`sky ${paused || !visible ? 'sky--still' : ''}`} viewBox="0 0 640 460" aria-hidden="true">
        {STARS.map(({ style, stars }, i) => (
          <g key={i} className="sky__stars" style={style}>
            {stars.map((star, j) => <circle key={j} {...star} />)}
          </g>
        ))}
        {CONSTELLATIONS.map(({ delay, points }) => (
          <g key={delay} className="sky__constellation" style={{ animationDelay: `${delay}s` }}>
            <polyline points={points.map(([x, y]) => `${x},${y}`).join(' ')} />
            {points.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r} />)}
          </g>
        ))}
        <defs>
          <radialGradient id="sky-glow">
            <stop offset="0" stopColor="#fff" />
            <stop offset=".35" stopColor="#fff" stopOpacity=".8" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          {/* Larger than the sky: the light can stand at its edge. */}
          <mask id="sky-mask" maskUnits="userSpaceOnUse" x="-200" y="-200" width="1040" height="860">
            <circle className="sky__light" r="110" fill="url(#sky-glow)" />
          </mask>
        </defs>
        <g className="sky__lit" mask="url(#sky-mask)">
          {STARS.flatMap(({ stars }) => stars).map(({ cx, cy, r }, i) => <circle key={i} cx={cx} cy={cy} r={r * 1.5} />)}
          {CONSTELLATIONS.map(({ delay, points }) => (
            <g key={delay} className="sky__lit-constellation">
              <polyline points={points.map(([x, y]) => `${x},${y}`).join(' ')} />
              {points.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r * 1.4} />)}
            </g>
          ))}
        </g>
        <g className="sky__orbits" transform="translate(320 230)">
          <circle r="160" strokeWidth=".7" opacity=".13" />
          <circle r="127" strokeWidth=".8" opacity=".18" />
          <circle r="92" strokeWidth="1.1" opacity=".4" />
          <circle r="54" strokeWidth="1.8" opacity=".88" />
          <circle className="sky__body" r="7.8" />
          <g transform="rotate(-35)">
            <ellipse rx="185" ry="50" strokeWidth="2" opacity=".95" />
            <circle className="sky__body sky__satellite" r="5.5" />
          </g>
          <circle className="sky__body sky__moon" r="2.5" opacity=".58" />
        </g>
      </svg>
      <button type="button" className="sky-toggle" onClick={() => setPaused(p => !p)}>
        <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
          <path d={paused ? 'M5 3v10l8-5z' : 'M4 3h3v10H4zm5 0h3v10H9z'} />
        </svg>
        {t(paused ? 'home.hero.resumeMotion' : 'home.hero.pauseMotion')}
      </button>
    </>
  )
}
