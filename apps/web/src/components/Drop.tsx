import { useLayoutEffect, useRef } from 'react'
import { still } from '../lib/motion'

export interface Box { l: number; t: number; r: number; b: number }
const MS = 460
const CHOSEN = '[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]'

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const out = (x: number) => 1 - (1 - x) ** 3
const inOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2)
const mix = (a: number, b: number, k: number) => a + (b - a) * k

/** The drop at `p` (0 to 1) of its way: the front edge goes first, the back edge catches up, then a small squash against the front. */
export function dropAt(from: Box, to: Box, p: number): Box {
  const front = out(clamp(p / 0.5))
  const back = inOut(clamp((p - 0.08) / 0.57))
  const squash = (to.r - to.l) * 0.07 * Math.sin(Math.PI * clamp((p - 0.65) / 0.35))
  const right = to.l + to.r >= from.l + from.r
  // Thinner while it is long, as a drop is.
  const thin = (to.b - to.t) * 0.12 * Math.sin(Math.PI * clamp(p / 0.65))
  return {
    l: right ? mix(from.l, to.l, back) + squash : mix(from.l, to.l, front),
    r: right ? mix(from.r, to.r, front) : mix(from.r, to.r, back) - squash,
    t: mix(from.t, to.t, front) + thin,
    b: mix(from.b, to.b, front) - (to.b - to.t > 4 ? thin : 0),
  }
}

/**
 * The mark of the chosen one in a group (tabs, options): a line under it or a pill behind it, that stretches to the next
 * one like a drop (skill `motion`). Put it in the group, next to the buttons. It finds the chosen one by its ARIA state, so
 * the state and the mark never differ. Painted with `clip-path`: nothing in the layout moves, and the corners keep their shape.
 * `line`: the line's distance below the chosen one; without it, a pill.
 */
export function Drop({ line }: { line?: number }) {
  const layer = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = layer.current!
    const group = el.parentElement!
    let chosen: Element | null = null
    let from: Box | null = null
    let to: Box | null = null
    let run: Animation | null = null
    const radius = line === undefined ? 'var(--drop-radius, 8px)' : '1px'
    const clip = (b: Box) => `inset(${b.t}px calc(100% - ${b.r}px) calc(100% - ${b.b}px) ${b.l}px round ${radius})`
    const size = (b: Box) => {
      el.style.width = `${b.r}px`
      el.style.height = `${b.b}px`
    }
    const place = () => {
      const next = group.querySelector(CHOSEN)
      const box = next?.getBoundingClientRect()
      if (!next || !box?.width) {
        run?.cancel()
        chosen = to = null
        el.style.opacity = '0'
        return
      }
      const zero = el.getBoundingClientRect()
      // A dialog can still grow when this mounts: the boxes on the screen are smaller then.
      const k = group.getBoundingClientRect().width / group.offsetWidth || 1
      const b = { l: (box.left - zero.left) / k, r: (box.right - zero.left) / k, t: (box.top - zero.top) / k, b: (box.bottom - zero.top) / k }
      const target = line === undefined ? b : { ...b, t: b.b + line - 2, b: b.b + line }
      if (to && next === chosen && (Object.keys(b) as (keyof Box)[]).every((k) => Math.abs(target[k] - to![k]) < 0.5)) return
      // Where it is now, in the middle of its way too.
      const at = run?.playState === 'running' && from && to ? dropAt(from, to, Number(run.currentTime ?? 0) / MS) : to
      const moved = chosen !== next
      const sameRow = !!at && Math.abs(at.b - target.b) < 4
      run?.cancel()
      run = null
      from = at
      to = target
      chosen = next
      size(target)
      el.style.clipPath = clip(target)
      el.style.opacity = '1'
      if (!moved || !el.animate || still()) return
      // The first look has no motion. From another row, or from nowhere: it appears.
      if (!ready) return
      if (!at || !sameRow) {
        run = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140 })
        from = target
        return
      }
      // Wide enough for both ends while it moves, and no longer: the layer must not make a narrow group scroll.
      size({ ...target, r: Math.max(target.r, at.r), b: Math.max(target.b, at.b) })
      run = el.animate(Array.from({ length: 24 }, (_, i) => ({ clipPath: clip(dropAt(at, target, i / 23)) })), { duration: MS })
      run.onfinish = () => size(target)
    }
    let ready = false
    place()
    ready = true
    const changes = new MutationObserver(place)
    changes.observe(group, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected', 'aria-pressed', 'aria-current'] })
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    sizes?.observe(group)
    for (const c of group.querySelectorAll('button, a')) sizes?.observe(c)
    return () => {
      run?.cancel()
      changes.disconnect()
      sizes?.disconnect()
    }
  }, [line])
  return <span ref={layer} className="drop" aria-hidden="true" />
}
