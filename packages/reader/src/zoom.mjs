// #1921: the zoom of a fixed-layout book (a PDF, a CBZ, a pre-paginated EPUB), foliate's `zoom` attribute: 'fit-page'
// (the whole page on screen, foliate's default), 'fit-width', or a scale (CSS px per page unit). Pure, page and host:
// the page sets it and says the scale shown (`zoom`); the host keeps it per book and offers it in the settings.

export const ZOOM_MIN = 0.25
export const ZOOM_MAX = 4
/** One − or + step: the scale shown times 1.25, or divided by it. */
export const ZOOM_STEP = 1.25

/** A zoom foliate takes: a fit, or a scale in range. */
export const isZoom = (z) => z === 'fit-page' || z === 'fit-width' || (typeof z === 'number' && Number.isFinite(z) && z >= ZOOM_MIN && z <= ZOOM_MAX)

/** A scale kept in range, two decimals. */
export const zoomScale = (s) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(s * 100) / 100))

/**
 * The scale one step in (`dir` 1) or out (-1) from the scale shown; null when the range stops it (a fit beyond the
 * range: a step must never move the other way).
 */
export function zoomStep(scale, dir) {
  const next = zoomScale(scale * ZOOM_STEP ** dir)
  return (dir > 0 ? next > scale : next < scale) ? next : null
}

/** The zoom of a keydown: Ctrl or Cmd with + or = (in), − (out), 0 (fit page); else null (the key is not ours). */
export function zoomKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null
  if (e.key === '+' || e.key === '=') return 'in'
  if (e.key === '-' || e.key === '_') return 'out'
  return e.key === '0' ? 'fit-page' : null
}

/** A host's read of `zoom`: `{ zoom, percent }` (the scale shown, in percent), or null. Never throws. */
export function readZoom(m) {
  if (m?.type !== 'zoom' || !isZoom(m.zoom) || !Number.isInteger(m.percent) || m.percent < 1 || m.percent > 10000) return null
  return { zoom: m.zoom, percent: m.percent }
}

/** A stored zoom (its string) read back, or null. */
export const parseZoom = (s) => (s === 'fit-page' || s === 'fit-width' ? s : isZoom(Number(s)) ? Number(s) : null)
