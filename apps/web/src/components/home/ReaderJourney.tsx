import { useEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { AssistantLogo } from '../../reader/assistant/AssistantLogo'

const STAGES = ['read', 'understand', 'discuss', 'keep', 'review'] as const

/** What the phone shows, in order: the stage it belongs to, and how long it stays when the demonstration plays. */
const SCREENS = [
  { id: 'library', stage: 'read', ms: 2200 },
  { id: 'page', stage: 'read', ms: 4500 },
  { id: 'selected', stage: 'understand', ms: 2200 },
  { id: 'explained', stage: 'understand', ms: 4800 },
  { id: 'highlighted', stage: 'understand', ms: 2800 },
  { id: 'question', stage: 'discuss', ms: 3200 },
  { id: 'answer', stage: 'discuss', ms: 6500 },
  { id: 'kept', stage: 'keep', ms: 5200 },
  { id: 'card', stage: 'review', ms: 3200 },
  { id: 'cardBack', stage: 'review', ms: 4500 },
  { id: 'done', stage: 'review', ms: 0 },
] as const
type Screen = typeof SCREENS[number]['id']
const LAST = SCREENS.length - 1
const indexOf = (id: Screen) => SCREENS.findIndex(s => s.id === id)

/** The labels and the order of the reading screen's card (ReaderCard.tsx). The fills are in home.css. */
const COLORS = { yellow: 'highlightYellow', green: 'highlightGreen', pink: 'highlightPink', blue: 'highlightBlue' } as const
type Color = keyof typeof COLORS

interface State {
  at: number
  /** The highlight the visitor made; null: none. */
  color: Color | null
  playing: boolean
  /** Played, or used by the visitor: it does not start by itself any more. */
  used: boolean
}
type Action =
  | { do: 'appear' | 'tick' | 'pause' | 'still' | 'toggle' }
  | { do: 'replay'; play: boolean }
  | { do: 'go'; to: Screen; color?: Color }

const START: State = { at: 0, color: null, playing: false, used: false }

function reduce(state: State, action: Action): State {
  switch (action.do) {
    case 'appear': return state.used ? state : { ...state, playing: true, used: true }
    case 'tick': {
      const at = Math.min(state.at + 1, LAST)
      return { ...state, at, playing: at < LAST, color: SCREENS[at].id === 'highlighted' ? state.color ?? 'yellow' : state.color }
    }
    case 'pause': return state.used && !state.playing ? state : { ...state, playing: false, used: true }
    // Not `pause`: a demonstration that did not start yet can still start by itself later.
    case 'still': return state.playing ? { ...state, playing: false } : state
    case 'toggle': return state.at === LAST ? { ...START, playing: true, used: true } : { ...state, playing: !state.playing, used: true }
    case 'replay': return { ...START, playing: action.play, used: true }
    case 'go': return { at: indexOf(action.to), color: action.color ?? state.color, playing: false, used: true }
  }
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const STEPS = Array.from({ length: 21 }, (_, i) => i / 20)

/** True while half of the element is on the screen, or while it fills half of a screen that is too low for that. */
function useOnScreen(ref: RefObject<HTMLElement | null>) {
  const [onScreen, setOnScreen] = useState(false)
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      const { intersectionRect: seen, boundingClientRect: all, rootBounds: view } = entries[entries.length - 1]
      setOnScreen(seen.height > 0 && seen.height >= Math.min(all.height, view?.height ?? Infinity) / 2)
    }, { threshold: STEPS })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return onScreen
}

/**
 * The journey of a reader, in a phone that the visitor can use: read, understand, discuss, keep, review. It plays once
 * when it comes on the screen, and the first action of the visitor in the phone pauses it. All texts are written in
 * advance: no request, nothing saved. It looks like the phone design of the app, but it shares no logic with it.
 * `children`: the heading, over the list of the stages. `still`: the visitor paused the motion of the page, so it does
 * not start by itself.
 */
export function ReaderJourney({ still = false, children }: { still?: boolean; children?: ReactNode }) {
  const { t } = useTranslation()
  const [state, dispatch] = useReducer(reduce, START)
  const { at, color, playing } = state
  const { id, stage, ms } = SCREENS[at]
  const root = useRef<HTMLDivElement>(null)
  const phone = useRef<HTMLDivElement>(null)
  const byHand = useRef(false)
  const onScreen = useOnScreen(phone)
  /** A finger or the mouse button is down in the phone: the control under it stays until it is up. */
  const [held, setHeld] = useState(false)
  const running = playing && onScreen && !held

  useEffect(() => {
    if (onScreen && !still && !reducedMotion()) dispatch({ do: 'appear' })
  }, [onScreen, still])

  useEffect(() => {
    if (still) dispatch({ do: 'still' })
  }, [still])

  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => dispatch({ do: 'tick' }), ms)
    return () => clearTimeout(timer)
  }, [running, at, ms])

  // The button that the visitor pressed is gone: the focus goes to the next one.
  useEffect(() => {
    if (byHand.current) root.current?.querySelector<HTMLElement>('[data-next]')?.focus({ preventScroll: true })
    byHand.current = false
  }, [at])

  const go = (to: Screen, highlight?: Color) => {
    byHand.current = true
    dispatch({ do: 'go', to, color: highlight })
  }
  const reading = ['page', 'selected', 'explained', 'highlighted'].includes(id)
  const passage = t('home.demo.passage')
  const mark = color && <mark className="home-demo__mark" data-color={color}>{passage}</mark>

  return (
    <div ref={root} className="home-demo" role="group" aria-label={t('home.demo.label')}>
      <div className="home-demo__copy">{children}</div>
      <ol className="home-demo__stages">
        {STAGES.map((s, i) => (
          <li key={s} data-current={s === stage || undefined} data-reached={i <= STAGES.indexOf(stage) || undefined} style={{ '--i': i } as CSSProperties}>
            {/* The focus stays here, so the visitor can go on to the next stage. */}
            <button type="button" aria-current={s === stage ? 'step' : undefined} onClick={() => dispatch({ do: 'go', to: SCREENS.find(({ stage }) => stage === s)!.id })}>
              <strong>{t(`home.demo.${s}`)}</strong>
            </button>
            <span>{t(`home.demo.${s}Text`)}</span>
          </li>
        ))}
      </ol>

      {/* A focus or a click in the phone pauses it, so no control goes away under the visitor. A scroll does not. */}
      <div
        ref={phone}
        className="home-demo__phone theme-light"
        data-running={running || undefined}
        style={{ '--ms': `${ms}ms` } as CSSProperties}
        onFocus={() => dispatch({ do: 'pause' })}
        onClick={() => dispatch({ do: 'pause' })}
        onPointerDown={() => setHeld(true)}
        onPointerUp={() => setHeld(false)}
        onPointerCancel={() => setHeld(false)}
        onPointerLeave={() => setHeld(false)}
      >
        <div className="home-demo__screen" aria-live={playing ? 'off' : 'polite'}>
          {id === 'library' && (
            <div className="home-demo__view home-demo__view--center">
              <p className="home-demo__small">{t('home.demo.continueReading')}</p>
              <div className="home-demo__cover" aria-hidden="true"><i /></div>
              <p className="home-demo__title">{t('home.demo.book')}</p>
              <p className="home-demo__small">{t('home.demo.author')}</p>
              <div className="home-demo__bar" aria-hidden="true" />
              <button type="button" className="home-demo__primary press-main" data-next onClick={() => go('page')}>{t('library.continue')}</button>
            </div>
          )}

          {reading && (
            <div className="home-demo__view home-demo__view--page">
              <div className="home-demo__top">
                <button type="button" className="home-demo__icon" aria-label={t('v2Reader.backToLibrary')} onClick={() => go('library')}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 12H5m7-7-7 7 7 7" /></svg>
                </button>
                <p><strong>{t('home.demo.book')}</strong> <span className="home-demo__small">{t('home.demo.chapter')}</span></p>
                <button type="button" className="home-demo__icon" aria-label={t('v2Reader.discussAssistant')} onClick={() => go('question')}>
                  <AssistantLogo assistant={null} />
                </button>
              </div>
              <div className="home-demo__text">
                <p className="home-demo__small">{t('home.demo.retold')}</p>
                <p>{t('home.demo.before')}</p>
                {id === 'page'
                  ? <p><button type="button" className="home-demo__passage" data-next onClick={() => go('selected')}>{mark || passage}</button></p>
                  : <p>{mark || <span className="home-demo__selection">{passage}</span>}</p>}
                <p>{t('home.demo.after')}</p>
              </div>
              {id === 'page' && <p className="home-demo__hint">{t('home.demo.hint')}</p>}
              {(id === 'selected' || id === 'explained') && (
                <div className="home-demo__card">
                  <p className="home-demo__quote">{passage}</p>
                  {id === 'explained' && <p>{t('home.demo.explanation')}</p>}
                  <div className="home-demo__actions">
                    {(Object.keys(COLORS) as Color[]).map((c, i) => (
                      <button
                        key={c} type="button" className="home-demo__swatch" data-color={c} data-next={(id === 'explained' && i === 0) || undefined}
                        aria-label={t(`reader.selectionToolbar.${COLORS[c]}`)} onClick={() => go('highlighted', c)}
                      />
                    ))}
                    {id === 'selected' && (
                      <button type="button" className="home-demo__action" data-next onClick={() => go('explained')}>{t('reader.selectionToolbar.explain')}</button>
                    )}
                  </div>
                </div>
              )}
              {id === 'highlighted' && (
                <div className="home-demo__card">
                  <p>{t('home.demo.highlighted')}</p>
                  <button type="button" className="home-demo__primary press-main" data-next onClick={() => go('question')}>{t('v2Reader.discussAssistant')}</button>
                </div>
              )}
              <p className="home-demo__foot home-demo__small">{t('home.demo.progress')}</p>
            </div>
          )}

          {(id === 'question' || id === 'answer') && (
            <div className="home-demo__view home-demo__view--chat">
              <div className="home-demo__top">
                <AssistantLogo assistant={null} />
                <p><strong>{t('home.demo.assistant')}</strong> <span className="home-demo__small">{t('home.demo.simulated')}</span></p>
              </div>
              <div className="home-demo__talk">
                <p className="home-demo__small">{t('home.demo.shared')}</p>
                {id === 'answer' && (
                  <>
                    <p className="home-demo__bubble home-demo__bubble--reader">{t('home.demo.question')}</p>
                    <p className="home-demo__bubble">{t('home.demo.answer')}</p>
                    <p className="home-demo__bubble">{t('home.demo.offer')}</p>
                    <button type="button" className="home-demo__primary press-main" data-next onClick={() => go('kept')}>{t('home.demo.save')}</button>
                  </>
                )}
              </div>
              {id === 'question' && (
                <div className="home-demo__composer">
                  <p>{t('home.demo.question')}</p>
                  <button type="button" className="home-demo__primary press-main" data-next onClick={() => go('answer')}>{t('home.demo.send')}</button>
                </div>
              )}
            </div>
          )}

          {id === 'kept' && (
            <div className="home-demo__view">
              <p className="home-demo__title">{t('home.demo.book')}</p>
              <p className="home-demo__small">{t('home.demo.chapter')}</p>
              <div className="home-demo__note">
                <p className="home-demo__small">{t('library.notes.assistant')}</p>
                <p><strong>{t('home.demo.question')}</strong></p>
                <p>{t('home.demo.insight')}</p>
              </div>
              {mark && (
                <div className="home-demo__note">
                  <p className="home-demo__small">{t('home.demo.yourHighlight')}</p>
                  <p className="home-demo__serif">{mark}</p>
                </div>
              )}
              <button type="button" className="home-demo__primary press-main" data-next onClick={() => go('card')}>{t('home.demo.startReview')}</button>
            </div>
          )}

          {(id === 'card' || id === 'cardBack') && (
            <div className="home-demo__view home-demo__view--center">
              <p className="home-demo__small">{t('home.demo.review')}</p>
              <div className="home-demo__flash">
                <p className="home-demo__serif">{t('home.demo.question')}</p>
                {id === 'card'
                  ? <button type="button" className="home-demo__action" data-next onClick={() => go('cardBack')}>{t('vocabulary.review.tapToFlip')}</button>
                  : <p>{t('home.demo.insight')}</p>}
              </div>
              {id === 'cardBack' && (
                <>
                  <p className="home-demo__small">{t('vocabulary.review.didYouRemember')}</p>
                  <div className="home-demo__actions">
                    {(['forgot', 'almost', 'knew'] as const).map(k => (
                      <button key={k} type="button" className="home-demo__action" data-next={k === 'knew' || undefined} onClick={() => go('done')}>{t(`vocabulary.review.${k}`)}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {id === 'done' && (
            <div className="home-demo__view home-demo__view--center">
              <div className="home-demo__cover" aria-hidden="true"><i /></div>
              <p className="home-demo__title">{t('home.demo.doneTitle')}</p>
              <p>{t('home.demo.doneText')}</p>
            </div>
          )}
        </div>
      </div>

      <div className="home-demo__controls">
        <button type="button" onClick={() => dispatch({ do: 'toggle' })}>
          <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true"><path d={playing ? 'M4 3h3v10H4zm5 0h3v10H9z' : 'M5 3v10l8-5z'} /></svg>
          {t(playing ? 'home.demo.pause' : 'home.demo.play')}
        </button>
        <button type="button" data-next={id === 'done' || undefined} onClick={() => dispatch({ do: 'replay', play: !reducedMotion() })}>
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.6-3.7M4.5 1.5v3h3" /></svg>
          {t('home.demo.replay')}
        </button>
        <p>{t('home.demo.example')}</p>
      </div>
    </div>
  )
}
