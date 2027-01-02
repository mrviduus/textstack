// How a new highlight paints across its lines, and a new saved word's underline draws (the `motion` skill's numbers; the
// page does not see the app's motion tokens). Pure: the page animates the rects that foliate's Overlayer made.

/** One line's time, ms, and its curve (`--motion-base`, `--ease-enter`). */
export const PAINT_MS = 200
export const PAINT_EASE = 'cubic-bezier(0.2, 0.9, 0.3, 1)'
/** Each line starts this long after the line before it; the last one starts at `LAST_START_MS` at the latest. */
const STEP_MS = 40
const LAST_START_MS = 160
/** A paint is over by then. */
export const LAST_PAINT_MS = LAST_START_MS + PAINT_MS

/**
 * For each rect of a range (`getClientRects` order): the point its line grows from and the line's delay. Inline elements
 * cut one line into several rects: they share both, so the line grows as one. Right-to-left text grows from the right,
 * a vertical line from the top.
 */
export function paintLines(rects, { rtl = false, vertical = false } = {}) {
  const [from, to] = vertical ? ['left', 'right'] : ['top', 'bottom']
  const lines = []
  const lineOf = [...rects].map((r) => {
    const line = lines.at(-1)
    const middle = (r[from] + r[to]) / 2
    if (!line || middle < line[from] || middle > line[to]) return lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }) - 1
    line.left = Math.min(line.left, r.left)
    line.right = Math.max(line.right, r.right)
    line.top = Math.min(line.top, r.top)
    line.bottom = Math.max(line.bottom, r.bottom)
    return lines.length - 1
  })
  const step = Math.min(STEP_MS, LAST_START_MS / Math.max(1, lines.length - 1))
  return lineOf.map((i) => ({ x: rtl && !vertical ? lines[i].right : lines[i].left, y: lines[i].top, delay: i * step }))
}
