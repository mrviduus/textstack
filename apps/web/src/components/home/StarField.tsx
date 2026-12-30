import { useEffect, useRef } from 'react'

/** A fixed seed gives the same stars at each visit. Most are quiet, and a few are bright. The place is a part of the screen, from 0 to 1. */
const STARS = (() => {
  let seed = 317
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 150 }, () => ({ x: random(), y: random(), r: 0.5 + random() * 0.8, alpha: 0.14 + random() ** 2 * 0.42 }))
})()
/** A star answers the mouse pointer from this far, in pixels. */
const REACH = 115
/** Only a star this bright (0 to 1) can be part of the constellation at the pointer. */
const LINKED = 0.35

function paint(ctx: CanvasRenderingContext2D, w: number, h: number, pointer: { x: number; y: number } | null) {
  ctx.clearRect(0, 0, w, h)
  const near: { x: number; y: number; light: number }[] = []
  for (const star of STARS) {
    const x = star.x * w
    const y = star.y * h
    const light = pointer ? Math.max(0, 1 - Math.hypot(x - pointer.x, y - pointer.y) / REACH) : 0
    if (light > LINKED) near.push({ x, y, light })
    ctx.beginPath()
    ctx.arc(x, y, star.r + light * 0.8, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(174,224,193,${star.alpha + light * 0.4})`
    ctx.fill()
  }
  // The closest star, with a line to the next two.
  const [closest, ...others] = near.sort((a, b) => b.light - a.light)
  ctx.lineWidth = 0.65
  for (const star of others.slice(0, 2)) {
    ctx.beginPath()
    ctx.moveTo(closest.x, closest.y)
    ctx.lineTo(star.x, star.y)
    ctx.strokeStyle = `rgba(165,223,188,${0.3 * star.light})`
    ctx.stroke()
  }
}

/**
 * The stars behind the whole landing page. Near the mouse pointer they get brighter, and the closest three make a
 * constellation. A frame is drawn only after an event, so nothing runs while the visitor does nothing. A touch, `still`
 * and reduced motion leave the stars as they are.
 */
export function StarField({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let pointer: { x: number; y: number } | null = null
    let frame = 0

    const draw = () => {
      frame = 0
      const box = canvas.getBoundingClientRect()
      paint(ctx, box.width, box.height, pointer && { x: pointer.x - box.x, y: pointer.y - box.y })
    }
    const schedule = () => { frame ||= requestAnimationFrame(draw) }
    const follow = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || still || reduced.matches) return
      pointer = { x: e.clientX, y: e.clientY }
      schedule()
    }
    const rest = () => {
      if (!pointer) return
      pointer = null
      schedule()
    }
    const size = new ResizeObserver(() => {
      const scale = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(canvas.clientWidth * scale)
      canvas.height = Math.round(canvas.clientHeight * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      draw()
    })
    size.observe(canvas)

    const listeners = new AbortController()
    const options = { passive: true, signal: listeners.signal }
    window.addEventListener('pointermove', follow, options)
    window.addEventListener('blur', rest, options)
    document.documentElement.addEventListener('pointerleave', rest, options)
    reduced.addEventListener('change', rest, options)
    return () => {
      listeners.abort()
      size.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [still])

  return <div className="home-stars" aria-hidden="true"><canvas ref={ref} /></div>
}
