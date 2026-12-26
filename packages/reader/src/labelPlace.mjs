// Where the translation label of a saved word goes (#2130): over the longest line of its text, inside the page column of
// that line. Pure; page.mjs measures and draws. Horizontal text only.

/** A shortened label is useful with at least half of the translation and at least this many letters; else no label is drawn. */
const MIN_LETTERS = 4

/**
 * The columns of a section, from its root's computed style and box (foliate's paginator sets them): `at(x)` is the
 * column that holds `x`. `column-width: auto` (scrolled mode, a fixed layout) is one column, the root's content box.
 */
export function columnsOf({ columnWidth, columnGap, paddingLeft, paddingRight }, { left, width }) {
  const px = (v) => parseFloat(v) || 0
  const start = left + px(paddingLeft)
  const content = width - px(paddingLeft) - px(paddingRight)
  const column = px(columnWidth)
  if (!column) return { at: () => ({ left: start, right: start + content }) }
  // The browser stretches the columns to fill the box; each next page of the section repeats the same step, on either side.
  const gap = px(columnGap)
  const step = (content + gap) / Math.max(1, Math.floor((content + gap) / (column + gap)))
  return {
    at: (x) => {
      const at = start + Math.floor((x - start) / step) * step
      return { left: at, right: at + step - gap }
    },
  }
}

const middle = (r) => r.left + r.width / 2

/** The longest line of a text's `rects` (one line is several rects when the text has inline tags), and its column. */
export function longestLine(rects, columns) {
  let best = null
  let line = null
  for (const r of rects) {
    if (!r.width) continue
    const room = columns.at(middle(r))
    const y = r.top + r.height / 2
    if (line && line.room.left === room.left && y > line.top && y < line.bottom) {
      line.left = Math.min(line.left, r.left)
      line.right = Math.max(line.right, r.left + r.width)
      line.top = Math.min(line.top, r.top)
    } else line = { left: r.left, right: r.left + r.width, top: r.top, bottom: r.top + r.height, room }
    if (!best || line.right - line.left > best.right - best.left) best = line
  }
  return best
}

/**
 * `text` centred on `x`, moved to stay in `room`, shortened with "…" when it is wider: `{ text, x }`, or null when what
 * is left would not be useful (the underline stays, and a tap shows the translation). `measure(text)`: its width.
 */
export function fitLabel(text, x, { left, right }, measure) {
  const put = (t, w) => ({ text: t, x: Math.min(Math.max(x, left + w / 2), right - w / 2) })
  const width = measure(text)
  if (width <= right - left) return put(text, width)
  // A letter with its marks is never cut in two.
  const letters = text.match(/\P{M}\p{M}*/gu) ?? []
  const least = Math.max(MIN_LETTERS, Math.ceil(letters.length / 2))
  for (let n = letters.length - 1; n >= least; n--) {
    const short = letters.slice(0, n).join('').trimEnd() + '…'
    const w = measure(short)
    // Isolated in its own direction, so the "…" ends a Hebrew or an Arabic translation too.
    if (w <= right - left) return put(`\u2068${short}\u2069`, w)
  }
  return null
}
