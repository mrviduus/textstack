import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Drop } from '../components/Drop'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useTranslation } from '../hooks/useTranslation'
import { still } from '../lib/motion'
import { readItem, writeItem } from '../lib/safeLocalStorage'
import { platform } from '../platform'
import type { Unseen, UnseenKind } from './hooks/useUnseen'
import { SettingsBody, type SettingsRows } from './ReaderSettings'
import { TocPane, type TocProps, type TocTab } from './ReaderToc'
import { answerTap, hop, SideIcon, type SideIconName } from './SideIcons'

type Section = TocTab | 'settings'

/** A release at this speed (px/ms) opens or closes the menu, however short the way was. */
const FLICK = 0.35
/** A finger that rested this long before it left has no speed. */
const RESTED_MS = 60
/** How long the handle stays bright after a new mark. */
const AWAKE_MS = 1800
/** Android's Back comes at most about 1 s after it took the swipe (measured on Android 17). */
const BACK_MS = 1200
const SHOWN_KEY = 'reader.sideShown'
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'

const NAME = {
  contents: 'v2Reader.contents', words: 'reader.words.tab', highlights: 'reader.toc.highlightsTab', bookmarks: 'reader.chrome.bookmarks',
  notes: 'reader.notes.tab', search: 'v2Reader.search', settings: 'v2Reader.settings',
} as const satisfies Record<Section, string>

interface Props {
  /** The menu is mounted: open, on its way, or under the finger. The host loads the lists then. */
  live: boolean
  onLive: (live: boolean) => void
  /** A book is on the screen. */
  reading: boolean
  /** The bars are hidden: the handle is only a trace. */
  rest: boolean
  /** A card, an image or a selection is open: no handle. */
  hidden: boolean
  /** A new number when a new mark arrives at the handle. */
  pulse: number
  handle: RefObject<HTMLButtonElement | null>
  title: string
  lists: Omit<TocProps, 'onClose'>
  settings: SettingsRows
  /** The assistant's button (it opens its own sheet over the menu), or `offline`; absent where no book can be discussed. */
  discuss?: ReactNode | 'offline'
  discussLabel: string
  /** Absent for a guest. */
  onFeedback?: () => void
  unseen: Unseen
  onSeen: (kind: UnseenKind) => void
  /** Ctrl/Cmd+F asked for the search: a new number each time. */
  searchAsked: number
}

interface Drag { id: number; x0: number; y0: number; from: number; x: number; t: number; speed: number; moved: boolean }

/**
 * The side menu of the reading screen on a phone: all of the screen, pulled out by a handle on the right edge. What the
 * book holds is at the top, what the reader can do is at the bottom. While a finger is down the menu is under it, 1:1;
 * then it goes on at the finger's speed. So the position is written to the elements, not to React's state.
 */
export function ReaderSide(props: Props) {
  const { live, reading, rest, hidden, pulse, handle, title, lists, settings, discuss, discussLabel, onFeedback, unseen, searchAsked } = props
  const { t } = useTranslation()
  const now = useRef(props)
  now.current = props
  const [open, setOpen] = useState(false)
  const menu = useFocusTrap(open)
  const shade = useRef<HTMLDivElement>(null)
  const wave = useRef<SVGSVGElement>(null)
  const sign = useRef<SVGSVGElement>(null)
  const list = useRef<HTMLDivElement>(null)
  /** The part of the menu that is off the screen: 1 closed, 0 open. */
  const off = useRef(1)
  const opened = useRef(false)
  const drag = useRef<Drag | null>(null)
  const moving = useRef<ReturnType<typeof setTimeout>>(undefined)
  const waiting = useRef<(() => void) | null>(null)
  const released = useRef(0)
  const [awake, setAwake] = useState(false)
  const nap = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [chosen, setChosen] = useState<Section | null>(null)
  const [needsNet, setNeedsNet] = useState(false)
  const [fresh, setFresh] = useState<ReadonlySet<string> | undefined>()

  const offered: Section[] = [
    ...(lists.toc.length ? ['contents' as const] : []), ...(lists.words ? ['words' as const] : []), ...(lists.highlights ? ['highlights' as const] : []),
    ...(lists.bookmarks ? ['bookmarks' as const] : []), ...(lists.notes ? ['notes' as const] : []), ...(lists.search ? ['search' as const] : []), 'settings',
  ]
  const section = chosen && offered.includes(chosen) ? chosen : offered[0]
  // A mark that the reader removed is not new.
  const news: Unseen = {
    words: unseen.words.filter((id) => !lists.words?.words || lists.words.words.some((w) => w.id === id)),
    highlights: unseen.highlights.filter((id) => !lists.highlights || lists.highlights.items.some((h) => h.id === id)),
  }
  const count = (s: Section) => (s === 'words' || s === 'highlights' ? news[s].length : 0)

  const wake = (ms?: number) => {
    clearTimeout(nap.current)
    setAwake(true)
    if (ms) nap.current = setTimeout(() => setAwake(false), ms)
  }
  /** Each moving part and what moves in it. */
  const ease = (ms: number) => {
    const way = ms ? `transform ${ms}ms ${EASE}, opacity ${ms}ms linear` : 'none'
    for (const el of [menu.current, shade.current, wave.current, sign.current]) if (el) el.style.transition = way
    if (handle.current) handle.current.style.transition = ms ? `${way}, visibility 0s ${opened.current ? ms : 0}ms` : 'none'
  }
  const put = (k: number) => {
    off.current = k
    const p = 1 - k
    if (menu.current) menu.current.style.transform = `translateX(${k * 100}%)`
    if (shade.current) shade.current.style.opacity = String(p * 0.4)
    // The handle goes with the edge of the menu. Its wave is pulled out first and is flat when the menu is open.
    if (handle.current) handle.current.style.transform = `translateX(${-p * innerWidth}px)`
    if (wave.current) wave.current.style.transform = `scaleX(${k * (1 + 3.2 * p)})`
    if (sign.current) Object.assign(sign.current.style, { transform: `translateX(${-Math.min(14, p * 60)}px)`, opacity: p ? String(Math.max(0, 1 - p * 1.8)) : '' })
  }
  const settle = (to: boolean, speed = 0) => {
    waiting.current?.()
    if (!menu.current) {
      // Not mounted yet: the layout effect below goes on.
      if (to) now.current.onLive(true)
      return
    }
    const was = opened.current
    const way = Math.abs(off.current - (to ? 0 : 1)) * innerWidth
    const ms = still() ? 1 : Math.round(Math.min(380, Math.max(170, speed ? (way / Math.abs(speed)) * 2.2 : 380)))
    opened.current = to
    setOpen(to)
    ease(ms)
    void menu.current.offsetWidth
    put(to ? 0 : 1)
    clearTimeout(moving.current)
    moving.current = setTimeout(() => {
      moving.current = undefined
      for (const el of [menu.current, shade.current, wave.current, sign.current, handle.current]) if (el) el.style.transition = ''
      if (!to) now.current.onLive(false)
    }, ms + 20)
    if (!to) return wake(ms + 900)
    if (was) return
    menu.current.querySelectorAll('[data-new-count]').forEach((b, i) => hop(b, ms * 0.7 + i * 80))
  }

  // Mounted for a finger: it stays under it. Mounted for anything else (a tap with a key, Ctrl+F, a link to the contents): it opens.
  useLayoutEffect(() => {
    if (live) {
      put(off.current)
      if (!drag.current) settle(true)
      return
    }
    clearTimeout(moving.current)
    moving.current = undefined
    waiting.current?.()
    drag.current = null
    opened.current = false
    setOpen(false)
    setChosen(null)
    setNeedsNet(false)
    setFresh(undefined)
    put(1)
  }, [live])
  const askedSeen = useRef(searchAsked)
  useLayoutEffect(() => {
    if (askedSeen.current === searchAsked) return
    askedSeen.current = searchAsked
    setChosen('search')
    if (live && !opened.current) settle(true)
  }, [searchAsked])

  // The finger. On `window`, by place: near the edge of an Android screen the touch goes to <html>, not to the handle.
  useEffect(() => {
    const start = (e: PointerEvent) => {
      waiting.current?.()
      // Caught on its way: from where it is now.
      const from = moving.current !== undefined && menu.current ? Math.min(1, Math.max(0, menu.current.getBoundingClientRect().left / innerWidth)) : off.current
      clearTimeout(moving.current)
      moving.current = undefined
      drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from, x: e.clientX, t: e.timeStamp, speed: 0, moved: false }
      ease(0)
      put(from)
    }
    const down = (e: PointerEvent) => {
      const h = handle.current
      if (!h || drag.current || e.button || now.current.hidden || opened.current) return
      const target = e.target as Node
      const box = h.getBoundingClientRect()
      if (!h.contains(target) && !(target === document.documentElement && e.clientX >= box.left && e.clientY >= box.top && e.clientY <= box.bottom)) return
      h.setPointerCapture?.(e.pointerId)
      wake()
      start(e)
      now.current.onLive(true)
    }
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (!d || e.pointerId !== d.id || e.clientX === d.x) return
      d.speed = (e.clientX - d.x) / Math.max(1, e.timeStamp - d.t)
      d.x = e.clientX
      d.t = e.timeStamp
      if (Math.abs(e.clientX - d.x0) > 6) d.moved = true
      if (d.moved) put(Math.min(1, Math.max(0, d.from + (e.clientX - d.x0) / innerWidth)))
    }
    const up = (e: PointerEvent) => {
      const d = drag.current
      if (!d || e.pointerId !== d.id) return
      // A very fast flick has few moves: its last step is here.
      move(e)
      drag.current = null
      released.current = Date.now()
      // A tap opens. A scroll that began on the handle does not.
      if (!d.moved) return settle(opened.current || Math.abs(e.clientY - d.y0) < 12)
      const speed = e.timeStamp - d.t > RESTED_MS ? 0 : d.speed
      settle(Math.abs(speed) > FLICK ? speed < 0 : off.current < (opened.current ? 0.3 : 0.75), speed)
    }
    const cancel = (e: PointerEvent) => {
      if (e.pointerId !== drag.current?.id) return
      drag.current = null
      if (opened.current || !platform.appShell) return settle(opened.current)
      // An older app, with no free area at the edge: Android took the swipe for its Back. That Back opens the menu; it waits at the edge.
      ease(140)
      put(0.9)
      const end = () => {
        clearTimeout(timer)
        offBack()
        waiting.current = null
      }
      const timer = setTimeout(() => settle(false), BACK_MS)
      const offBack = platform.onBackButton(() => settle(true))
      waiting.current = end
    }
    const drags = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel]] as const
    for (const [type, on] of drags) addEventListener(type, on, true)
    // In the menu: a move to the right, anywhere, takes it. The list still scrolls.
    let press: { x: number; y: number } | null = null
    let eaten = false
    const inMenu = (e: PointerEvent) => e.target instanceof Element && !!menu.current?.contains(e.target)
    const menuDown = (e: PointerEvent) => {
      eaten = false
      press = opened.current && !e.button && inMenu(e) && !(e.target as Element).closest('input, textarea') ? { x: e.clientX, y: e.clientY } : null
    }
    const menuMove = (e: PointerEvent) => {
      if (!press || drag.current) return
      const dx = e.clientX - press.x
      const dy = Math.abs(e.clientY - press.y)
      if (dy > 10 && dy > dx) press = null
      else if (dx > 10) {
        press = null
        eaten = true
        menu.current?.setPointerCapture?.(e.pointerId)
        start(e)
      }
    }
    const menuUp = () => { press = null }
    // The press that moved the menu is not a tap on a row.
    const click = (e: MouseEvent) => {
      if (!eaten) return
      eaten = false
      e.stopPropagation()
      e.preventDefault()
    }
    addEventListener('pointerdown', menuDown)
    addEventListener('pointermove', menuMove)
    addEventListener('pointerup', menuUp)
    addEventListener('pointercancel', menuUp)
    addEventListener('click', click, true)
    return () => {
      for (const [type, on] of drags) removeEventListener(type, on, true)
      removeEventListener('pointerdown', menuDown)
      removeEventListener('pointermove', menuMove)
      removeEventListener('pointerup', menuUp)
      removeEventListener('pointercancel', menuUp)
      removeEventListener('click', click, true)
      waiting.current?.()
      clearTimeout(moving.current)
      clearTimeout(nap.current)
    }
  }, [])

  // Android's own Back swipe starts at the same edge: not where the handle is.
  useEffect(() => {
    if (!platform.edgeHandle || hidden || open) return
    const tell = () => { if (handle.current) platform.edgeHandle!({ top: handle.current.offsetTop, width: handle.current.offsetWidth, height: handle.current.offsetHeight }) }
    tell()
    addEventListener('resize', tell)
    return () => {
      removeEventListener('resize', tell)
      platform.edgeHandle!(null)
    }
  }, [hidden, open])

  useEffect(() => (open ? platform.onBackButton(() => settle(false)) : undefined), [open])

  // The current chapter is in the middle of the list, before the menu is seen.
  useLayoutEffect(() => {
    const here = live && section === 'contents' && list.current?.querySelector<HTMLElement>('[aria-current]')
    const scroller = here && here.closest('ul')
    if (scroller) scroller.scrollTop += here.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (scroller.clientHeight - here.offsetHeight) / 2
  }, [live, section])
  useEffect(() => {
    if (!open) return
    const field = section === 'search' && !lists.search?.search.results.length
    list.current?.querySelector<HTMLElement>(field ? 'input' : '[aria-current]')?.focus({ preventScroll: true })
  }, [open, section])
  // Looked at: no longer new.
  useLayoutEffect(() => {
    if (!open) return
    const kind = section === 'words' || section === 'highlights' ? section : null
    setFresh(kind && news[kind].length ? new Set(news[kind]) : undefined)
    if (kind && unseen[kind].length) now.current.onSeen(kind)
  }, [open, section])

  useEffect(() => {
    if (!pulse) return
    wake(AWAKE_MS)
    if (still() || !wave.current?.animate) return
    const how = { duration: 440, easing: 'ease-out' }
    wave.current.animate([{ transform: 'none' }, { transform: 'scale(0.62, 1.06)' }, { transform: 'scale(1.42, 0.94)' }, { transform: 'scale(0.9, 1.02)' }, { transform: 'none' }], how)
    sign.current?.animate([{ transform: 'none' }, { transform: 'translateX(4px) scale(0.8)' }, { transform: 'translateX(-6px) scale(1.2)' }, { transform: 'none' }], how)
  }, [pulse])
  // One time on this device: the handle looks out, so a new reader sees it.
  useEffect(() => {
    if (!reading || hidden || readItem(SHOWN_KEY)) return
    writeItem(SHOWN_KEY, '1')
    if (still() || !wave.current?.animate) return
    const how: KeyframeAnimationOptions = { duration: 900, delay: 500, easing: 'ease-out', fill: 'backwards' }
    wave.current.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1.5)', offset: 0.45 }, { transform: 'scaleX(0.88)', offset: 0.72 }, { transform: 'none' }], how)
    sign.current?.animate([{ opacity: 0, transform: 'translateX(20px)' }, { opacity: 1, transform: 'translateX(-7px)', offset: 0.45 }, { opacity: 1, transform: 'none' }], how)
  }, [reading, hidden])

  const named = (name: string, n: number) => (n ? t('v2Reader.menuNew', { name, count: n }) : name)
  const tab = (s: Section) => {
    const n = count(s)
    return (
      <button key={s} type="button" role="tab" className="reader-side__btn" aria-selected={s === section} aria-label={named(t(NAME[s]), n)} title={t(NAME[s])}
        data-testid={`v2-${s}-tab`} data-new-count={n || undefined}
        onClick={(e) => { answerTap(e.currentTarget, s); setNeedsNet(false); setChosen(s) }}>
        <SideIcon name={s} />
        <Count n={n} />
      </button>
    )
  }
  const plain = (name: SideIconName, label: string, onClick: () => void, grey = false) => (
    <button type="button" className={`reader-side__btn${grey ? ' reader-side__btn--grey' : ''}`} aria-label={label} title={label}
      onClick={(e) => { if (!grey) answerTap(e.currentTarget, name); onClick() }}>
      <SideIcon name={name} />
    </button>
  )
  const top = offered.filter((s) => s !== 'search' && s !== 'settings')
  const total = news.words.length + news.highlights.length

  return (
    <>
      {live && <div ref={shade} className="reader-side__shade" aria-hidden="true" />}
      <button ref={handle} type="button" data-testid="side-handle" aria-haspopup="dialog" aria-expanded={open} aria-label={named(t('v2Reader.menu'), total)}
        className={`reader-side__handle${total ? ' reader-side__handle--new' : ''}${rest && !awake && !live ? ' reader-side__handle--rest' : ''}${hidden ? ' reader-side__handle--hidden' : ''}${open ? ' reader-side__handle--off' : ''}`}
        // A key or a screen reader. A finger has opened it already.
        onClick={() => { if (Date.now() - released.current > 500) settle(true) }}>
        <svg ref={wave} className="reader-side__wave" width="22" height="108" viewBox="0 0 22 108" aria-hidden="true"><path d="M23 0C23 26 1 30 1 54S23 82 23 108" /></svg>
        <svg ref={sign} className="reader-side__sign" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9.5 3L6 8l3.5 5" /><circle cx="8" cy="8" r="4.5" />
        </svg>
      </button>
      {live && (
        <div ref={menu} className="reader-side" role="dialog" aria-modal="true" aria-label={t('v2Reader.menu')} aria-hidden={!open || undefined} data-testid="reader-side"
          onKeyDown={(e) => {
            // Not the keys of a sheet that is over the menu (React sends them here too). The reader's own keys stay out.
            if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target) || e.key === 'Tab') return
            e.stopPropagation()
            if (e.key === 'Escape') settle(false)
            if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f' && lists.search) {
              e.preventDefault()
              setChosen('search')
            }
          }}>
          <div className="reader-side__head">
            <span className="reader-side__book">{title}</span>
            <button type="button" className="reader-side__close" aria-label={t('v2Reader.menuClose')} onClick={() => settle(false)}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          </div>
          {top.length > 0 && <div className="reader-side__tabs" role="tablist" aria-label={t('v2Reader.menuBook')}>{top.map(tab)}<Drop /></div>}
          <h2 className="reader-side__name">{t(NAME[section])}</h2>
          <div ref={list} className={`reader-side__body${section === 'settings' ? ' reader-side__body--settings' : ''}`} role="tabpanel" aria-label={t(NAME[section])}>
            {section === 'settings'
              ? <SettingsBody {...settings} sample />
              : <TocPane {...lists} tab={section} onClose={() => settle(false)} icons fresh={fresh} />}
          </div>
          <div role="status" className="reader-side__say">{needsNet && t('v2Reader.needsInternet')}</div>
          <div className="reader-side__tools">
            <div className="reader-side__tabs" role="tablist" aria-label={t('v2Reader.menuTools')}>{lists.search && tab('search')}{tab('settings')}<Drop /></div>
            {discuss === 'offline' ? plain('discuss', discussLabel, () => setNeedsNet(true), true) : discuss}
            {onFeedback && plain('feedback', t('v2Reader.report'), onFeedback)}
          </div>
        </div>
      )}
    </>
  )
}

/** How many are new. It keeps its number while it goes. */
function Count({ n }: { n: number }) {
  const last = useRef(n)
  if (n) last.current = n
  return last.current ? <span className={`reader-side__count${n ? '' : ' reader-side__count--gone'}`} aria-hidden="true">{last.current}</span> : null
}
