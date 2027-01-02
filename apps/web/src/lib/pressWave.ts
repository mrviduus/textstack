import { still } from './motion'

/** A soft mint wave in a main button (`.press-main`, controls.css), from the point of the tap. One listener for all; none on the reading page. */
export function startPressWave() {
  document.addEventListener('pointerup', (e) => {
    const button = e.button === 0 && e.target instanceof Element ? e.target.closest('.press-main') : null
    if (!button?.animate || still() || button.matches(':disabled, [aria-disabled="true"]') || button.closest('.v2-reader, .reader-sheet')) return
    const box = button.getBoundingClientRect()
    const x = e.clientX - box.left
    const y = e.clientY - box.top
    const far = Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y))
    button.animate([
      { clipPath: `circle(0 at ${x}px ${y}px)`, opacity: 0.6 },
      { clipPath: `circle(${far}px at ${x}px ${y}px)`, opacity: 0 },
    ], { duration: 600, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)', pseudoElement: '::after' })
  })
}
