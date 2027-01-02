import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { useTranslation } from '../hooks/useTranslation'
import { platform } from '../platform'
import { groupDots, MarkDots, MarkTip, THUMB_PX } from './MarkDots'
import type { Dot } from './hooks/useMarkDots'

/** The reader's page and the book's pages (the page's `relocate`: a PDF's pages, a reflowable book's equal parts). */
export interface Pages {
  page: number
  pages: number
}

/**
 * #1930: the wide bottom bar's pages. "41 / 270" is a button: a click turns it into a field with the page selected;
 * Enter goes to the page typed, Escape or a click away leaves it. The slider goes through the whole book: the page
 * number follows the thumb, and the book goes there when the thumb is let go (a key: at once).
 * The dots on the slider are the reader's marks (`MarkDots`). A press on a dot that does not move is about the dot, not
 * the page: with a mouse it goes there, with a finger the first one says what it is and the second one goes there.
 * `phone`: the slider only, the page number over the thumb while it is held.
 */
export function PageBar({ pages, onGo, dots = [], landed = null, onMark, track, phone = false, hidden = false }: {
  pages: Pages
  onGo: (page: number) => void
  dots?: Dot[]
  landed?: string | null
  onMark?: (dot: Dot) => void
  track?: RefObject<HTMLSpanElement | null>
  phone?: boolean
  /** The bars are hidden: no tip stays over the book. */
  hidden?: boolean
}) {
  const { t } = useTranslation()
  const own = useRef<HTMLSpanElement>(null)
  const bar = track ?? own
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    setWidth(el.offsetWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setWidth(el.offsetWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const groups = groupDots(dots, pages.pages, width)
  /** The dot the tip is about (its group's first), and whether a press opened it: then it stays, and its rows take a tap. */
  const [tip, setTip] = useState<{ id: string; open: boolean } | null>(null)
  const tipped = tip && groups.find((g) => g.dots.some((d) => d.id === tip.id))
  const press = useRef<{ x: number; id: string | null; moved: boolean } | null>(null)
  /** The group under the pointer: the nearest one, a finger is less exact. */
  const groupAt = (e: PointerEvent) => {
    const box = bar.current!.getBoundingClientRect()
    const off = (at: number) => Math.abs(box.left + THUMB_PX + at * (box.width - 2 * THUMB_PX) - e.clientX)
    const near = groups.reduce<(typeof groups)[number] | null>((a, g) => (!a || off(g.at) < off(a.at) ? g : a), null)
    return near && off(near.at) <= (e.pointerType === 'mouse' ? 8 : 16) ? near : null
  }
  const goMark = (dot: Dot) => {
    setTip(null)
    onMark?.(dot)
  }
  useEffect(() => { if (hidden) setTip(null) }, [hidden])
  // An open tip closes with a press anywhere else (one in the book takes the focus from this window), with Escape and with Back.
  const isOpen = !!tip?.open
  useEffect(() => {
    if (!isOpen) return
    const close = () => setTip(null)
    const away = (e: Event) => { if (!(e.target instanceof Node && bar.current?.contains(e.target))) close() }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    addEventListener('pointerdown', away, true)
    addEventListener('keydown', key, true)
    addEventListener('blur', close)
    const offBack = platform.onBackButton(close)
    return () => {
      offBack()
      removeEventListener('pointerdown', away, true)
      removeEventListener('keydown', key, true)
      removeEventListener('blur', close)
    }
  }, [isOpen])
  const [draft, setDraft] = useState<string | null>(null)
  /** The slider's page while the thumb is held; null when let go. */
  const [dragged, setDragged] = useState<number | null>(null)
  const shown = dragged ?? pages.page
  const go = (n: number) => {
    if (Number.isInteger(n) && n >= 1 && n <= pages.pages) onGo(n)
  }
  // A screen holds a few pages: the slider let go where it was moves nothing.
  const release = () => {
    if (dragged !== null && dragged !== pages.page) go(dragged)
    setDragged(null)
  }
  const onDown = (e: PointerEvent) => {
    if (e.button) return
    press.current = { x: e.clientX, id: groupAt(e)?.dots[0].id ?? null, moved: false }
  }
  const onMove = (e: PointerEvent) => {
    const p = press.current
    if (p && !p.moved && Math.abs(e.clientX - p.x) > 6) {
      p.moved = true
      setTip(null)
    }
    if (p || e.pointerType !== 'mouse' || isOpen) return
    const id = groupAt(e)?.dots[0].id
    if (id !== tip?.id) setTip(id ? { id, open: false } : null)
  }
  const onUp = (e: PointerEvent) => {
    const p = press.current
    press.current = null
    const group = p && !p.moved && p.id !== null ? groups.find((g) => g.dots[0].id === p.id) : undefined
    if (!group) return release()
    setDragged(null)
    const [first, second] = group.dots
    if (!second && (e.pointerType === 'mouse' || (tip?.open && tip.id === first.id))) goMark(first)
    else setTip({ id: first.id, open: true })
  }
  return (
    <>
      {phone ? null : draft !== null ? (
        <input
          className="v2-reader__page-input"
          aria-label={t('v2Reader.goToPage')}
          inputMode="numeric"
          autoFocus
          value={draft}
          size={String(pages.pages).length + 1}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 7))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              go(Number(draft))
              setDraft(null)
            } else if (e.key === 'Escape') {
              // The field's own Escape: the bars stay as they are.
              e.stopPropagation()
              setDraft(null)
            }
          }}
          onBlur={() => setDraft(null)}
        />
      ) : (
        <button type="button" className="v2-reader__page-jump" data-testid="v2-page" title={t('v2Reader.goToPage')}
          aria-label={t('v2Reader.pageOf', { page: shown, pages: pages.pages })} onClick={() => setDraft(String(pages.page))}>
          {shown} / {pages.pages}
        </button>
      )}
      <span ref={bar} className="v2-reader__track" onPointerLeave={() => { if (!isOpen) setTip(null) }}>
      <input
        type="range"
        className="v2-reader__slider"
        data-testid="v2-slider"
        min={1}
        max={pages.pages}
        value={shown}
        aria-label={t('v2Reader.pageSlider')}
        aria-valuetext={t('v2Reader.pageOf', { page: shown, pages: pages.pages })}
        onChange={(e) => setDragged(Number(e.target.value))}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        // A touch the browser takes over (a pan) ends with no pointerup: the place it reached still counts.
        onPointerCancel={() => { press.current = null; release() }}
        onKeyUp={release}
        onBlur={() => setDragged(null)}
      />
      <MarkDots groups={groups} landed={landed} />
      {phone && dragged !== null && press.current?.moved && <span className="mark-tip mark-tip--page" aria-hidden="true">{dragged} / {pages.pages}</span>}
      {tipped && <MarkTip group={tipped} open={isOpen} track={bar} onGo={goMark} />}
      </span>
    </>
  )
}
