import { still } from './motion'

/** A soft mint wave in a main button (`.press-main`, controls.css), from the point of the tap. One listener for all; none on the reading screen and its dialogs. `detail`: a click of the keyboard has no point. Capture: before the button's own work disables it. */
export function startPressWave() {
  document.addEventListener('click', (e) => {
    const button = e.detail > 0 && e.target instanceof Element ? e.target.closest('.press-main') : null
    if (!button?.animate || still() || button.matches(':disabled, [aria-disabled="true"]') || document.querySelector('.v2-reader')) return
    const box = button.getBoundingClientRect()
    const x = e.clientX - box.left
    const y = e.clientY - box.top
    const far = Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y))
    button.animate([
      { clipPath: `circle(0 at ${x}px ${y}px)`, opacity: 0.6 },
      { clipPath: `circle(${far}px at ${x}px ${y}px)`, opacity: 0 },
    ], { duration: 600, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)', pseudoElement: '::after' })
  }, true)
}
