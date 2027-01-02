import { Fragment, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { LocalizedLink } from '../LocalizedLink'
import { LEVELS, POINTS, drawGalaxy, type Place } from './galaxyScene'

/** The example library: the shelves and their books. The texts are in en.json, `home.galaxy`. */
const SHELVES = [
  { id: 'philosophy', books: ['meditations', 'mythOfSisyphus', 'theRepublic'] },
  { id: 'science', books: ['historyOfTime', 'cosmos', 'theSelfishGene'] },
  { id: 'technology', books: ['pragmaticProgrammer', 'dataIntensiveApps', 'cleanCode'] },
  { id: 'fiction', books: ['thePlague', 'remainsOfTheDay', 'theGreatGatsby'] },
  { id: 'sciFi', books: ['dune', 'foundation', 'solaris'] },
]
const IDEAS = ['premise', 'question', 'insight']
const BOOK = 2

const FLIGHT_MS = 840
/** The time between two frames: about 60 a second in a flight, and 30 when the galaxy only turns. */
const frameMs = (flying: boolean) => (flying ? 15 : 29)

interface View extends Place { shelf: number; book: number }
const START: View = { level: 0, point: 0, shelf: 0, book: 0 }

/** The view at another level. On the way in, the lit point is the shelf or the book that opens. */
function goTo(view: View, level: number): View {
  const next = { ...view, level }
  if (level > view.level) {
    if (view.level === 0 && view.point !== view.shelf) Object.assign(next, { shelf: view.point, book: 0 })
    if (view.level === 1) next.book = view.point
  }
  next.point = [next.shelf, next.book, 1][level]
  return next
}

/**
 * Draws the view on the canvas. The frames run only while the galaxy moves: not with `still`, not with reduced motion,
 * and not when the canvas or the tab is out of sight. Then a new view draws once.
 */
function useGalaxyCanvas(ref: RefObject<HTMLCanvasElement | null>, view: View, from: Place | null, still: boolean) {
  const now = useRef({ view, from, time: 0, changedAt: 0 })
  const redraw = useRef(() => {})

  useEffect(() => {
    if (now.current.from !== from) now.current.changedAt = performance.now()
    Object.assign(now.current, { view, from })
    redraw.current()
  }, [view, from])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let visible = true
    let frame = 0
    let last = 0
    let drawn = 0
    const stopped = () => still || reduced.matches

    const draw = () => {
      const { view, from, time, changedAt } = now.current
      const flight = stopped() ? 1 : Math.min(1, (performance.now() - changedAt) / FLIGHT_MS)
      drawGalaxy(ctx, canvas.clientWidth, canvas.clientHeight, time, view, from, flight)
    }
    const tick = (at: number) => {
      if (last) now.current.time += Math.min(75, at - last)
      last = at
      if (at - drawn > frameMs(at - now.current.changedAt < FLIGHT_MS)) {
        draw()
        drawn = at
      }
      frame = requestAnimationFrame(tick)
    }
    const start = () => {
      cancelAnimationFrame(frame)
      last = 0
      draw()
      if (visible && !document.hidden && !stopped()) frame = requestAnimationFrame(tick)
    }
    const fit = () => {
      const scale = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(canvas.clientWidth * scale)
      canvas.height = Math.round(canvas.clientHeight * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      draw()
    }

    redraw.current = draw
    const size = new ResizeObserver(fit)
    size.observe(canvas)
    const sight = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting
      start()
    })
    sight.observe(canvas)
    reduced.addEventListener('change', start)
    document.addEventListener('visibilitychange', start)
    fit()
    return () => {
      redraw.current = () => {}
      cancelAnimationFrame(frame)
      size.disconnect()
      sight.disconnect()
      reduced.removeEventListener('change', start)
      document.removeEventListener('visibilitychange', start)
    }
  }, [ref, still])
}

/** The words beside the galaxy: the promise of the app, a shelf or a book. */
function Copy({ view: { level, shelf, book }, leaving = false }: { view: View; leaving?: boolean }) {
  const { t } = useTranslation()
  const shelfKey = `home.galaxy.topics.${SHELVES[shelf].id}`
  const bookKey = `home.galaxy.books.${SHELVES[shelf].books[book]}`
  const [tag, title, text] = [
    ['', t('home.hero.title'), t('home.hero.description')],
    [t('home.galaxy.shelf'), t(`${shelfKey}.name`), t(`${shelfKey}.description`)],
    [t(`${bookKey}.author`), t(`${bookKey}.title`), `${t(`${bookKey}.theme`)} ${t('home.galaxy.bookText')}`],
  ][level]
  return (
    <div className={`galaxy__words ${leaving ? 'galaxy__words--leaving' : ''}`} aria-hidden={leaving || undefined} inert={leaving}>
      {tag && <p className="galaxy__tag">{tag}</p>}
      <h1 className={`galaxy__title ${level ? 'galaxy__title--inner' : ''}`}>{title}</h1>
      <p className="galaxy__text">{text}</p>
      <div className="home-cta">
        <LocalizedLink to="/library" className="home-cta__primary press-main">{t('home.hero.startReading')}</LocalizedLink>
      </div>
      {level === 0 && <p className="home-free">{t('home.hero.free')}</p>}
    </div>
  )
}

/**
 * The first screen of the landing page: a galaxy of shelves, a shelf of books, and a book with its ideas. Only a click,
 * a tap or the keyboard changes the level. A pointer or a focus only lights a point, and a scroll always scrolls the page.
 */
export function Galaxy({ still, onToggleMotion }: { still: boolean; onToggleMotion: () => void }) {
  const { t } = useTranslation()
  const [{ view, from }, setPlace] = useState<{ view: View; from: View | null }>({ view: START, from: null })
  const { level, point, shelf, book } = view
  const canvas = useRef<HTMLCanvasElement>(null)
  const trail = useRef<HTMLElement>(null)
  useGalaxyCanvas(canvas, view, from, still)

  // The button that the visitor pressed is gone: the focus goes to the level that opened.
  useEffect(() => {
    if (from) trail.current?.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true })
  }, [from])

  const light = (i: number) => setPlace(p => (p.view.point === i ? p : { ...p, view: { ...p.view, point: i } }))
  const open = (next: number, at = point) => setPlace(p => {
    const here = { ...p.view, point: at }
    return next === here.level ? { ...p, view: here } : { view: goTo(here, next), from: here }
  })

  const bookKey = `home.galaxy.books.${SHELVES[shelf].books[book]}`
  const labels = [
    SHELVES.map(s => t(`home.galaxy.topics.${s.id}.name`)),
    SHELVES[shelf].books.map(b => t(`home.galaxy.books.${b}.short`)),
    IDEAS.map(i => t(`home.galaxy.${i}`)),
  ][level]
  const pointKey = [`home.galaxy.topics.${SHELVES[level === 0 ? point : shelf].id}`, `home.galaxy.books.${SHELVES[shelf].books[point]}`, ''][level]
  const detail = [
    { title: t(`${pointKey}.name`), kind: '', text: t(`${pointKey}.description`) },
    { title: t(`${pointKey}.title`), kind: t(`${pointKey}.author`), text: t(`${pointKey}.theme`) },
    { title: t(`home.galaxy.${IDEAS[point]}Title`), kind: t(`home.galaxy.${IDEAS[point]}Kind`), text: t(`${bookKey}.${IDEAS[point]}`) },
  ][level]
  const place = `${level}-${shelf}-${book}`

  return (
    <section className={`galaxy ${still ? 'galaxy--still' : ''}`} aria-label={t('home.galaxy.label')}>
      <div className="galaxy__main">
        <div className="galaxy__copy">
          {from && <Copy key={`from-${place}`} view={from} leaving />}
          <Copy key={place} view={view} />
        </div>
        <div className="galaxy__visual">
          <div className="galaxy__sky">
            <canvas ref={canvas} aria-hidden="true" />
            <div key={place} className="galaxy__points">
              {POINTS[LEVELS[level]].map(([x, y], i) => (
                <button
                  key={labels[i]}
                  type="button"
                  className="galaxy__point"
                  data-on={i === point || undefined}
                  aria-pressed={level === BOOK ? i === point : undefined}
                  style={{ '--x': `${x}%`, '--y': `${y}%` } as CSSProperties}
                  // Not `enter`: a level that opens under a mouse at rest would light the point that comes there.
                  onPointerMove={() => light(i)}
                  onFocus={() => light(i)}
                  // The second click of a double click does not open one more level.
                  onClick={(e) => { if (e.detail < 2) open(Math.min(level + 1, BOOK), i) }}
                >
                  <span>{labels[i]}</span>
                </button>
              ))}
            </div>
          </div>
          {/* The lit point: a shelf, a book or an idea. Only an idea is new to a screen reader: the button says the rest. */}
          <div className="galaxy__detail" aria-live={level === BOOK ? 'polite' : undefined}>
            <Fragment key={level}>
              <h2>{detail.title}</h2>
              {detail.kind && <small>{detail.kind}</small>}
              <p>{detail.text}</p>
            </Fragment>
          </div>
        </div>
      </div>
      <div className="galaxy__bar">
        <nav ref={trail} className="galaxy__trail" aria-label={t('home.galaxy.trail')}>
          {LEVELS.map((name, i) => (
            <button key={name} type="button" aria-current={i === level ? 'step' : undefined} disabled={i > level} onClick={() => open(i)}>
              {t(`home.galaxy.${name}`)}
            </button>
          ))}
        </nav>
        <p className="galaxy__hint">{t(`home.galaxy.${LEVELS[level]}Hint`)}</p>
        <button type="button" className="galaxy__motion" onClick={onToggleMotion}>
          <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
            <path d={still ? 'M5 3v10l8-5z' : 'M4 3h3v10H4zm5 0h3v10H9z'} />
          </svg>
          {t(still ? 'home.hero.resumeMotion' : 'home.hero.pauseMotion')}
        </button>
      </div>
    </section>
  )
}
