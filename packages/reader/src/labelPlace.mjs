// Where the translation label of a saved word goes (#2130): over the longest line of its text, inside the page column of
// that line, and beside the labels of the words next to it (#2131). Pure; page.mjs measures and draws. Horizontal text only.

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

/**
 * Moves the labels of a line apart, none shortened: each stays in its page and over the middle of its word. False when
 * they do not all fit. A push from the left and one from the right both fit; half way between, each side moves as much.
 */
function pushApart(row) {
  const gap = Math.max(...row.map((l) => l.size)) / 2
  const last = row.length - 1
  const [least, most, fromLeft, fromRight] = [[], [], [], []]
  row.forEach((l, i) => { least[i] = Math.max(l.line.room.left, l.x - l.wide, i ? least[i - 1] + row[i - 1].wide + gap : -Infinity) })
  for (let i = last; i >= 0; i--) most[i] = Math.min(row[i].line.room.right - row[i].wide, row[i].x, i < last ? most[i + 1] - gap - row[i].wide : Infinity)
  if (row.some((_, i) => least[i] > most[i])) return false
  row.forEach((l, i) => { fromLeft[i] = Math.min(most[i], Math.max(l.left, i ? fromLeft[i - 1] + row[i - 1].wide + gap : -Infinity)) })
  for (let i = last; i >= 0; i--) fromRight[i] = Math.max(least[i], Math.min(row[i].left, i < last ? fromRight[i + 1] - gap - row[i].wide : Infinity))
  row.forEach((l, i) => { l.put = { text: l.alone.text, x: (fromLeft[i] + fromRight[i] + l.wide) / 2 } })
  return true
}

/** Shares one line between its labels, left to right. One with no room goes, and the rest share the line again without it. */
function shareRow(row) {
  if (pushApart(row)) return
  for (const l of row) l.room = { ...l.line.room }
  for (let n = 1; n < row.length; n++) {
    const [a, b] = [row[n - 1], row[n]]
    const gap = Math.max(a.size, b.size) / 2
    const between = (a.right + b.left) / 2
    // They touch: the border is between the two words, so each label has at least the width of its own word.
    const border = a.right + gap <= b.left ? between : Math.max(a.line.right, Math.min(between, b.line.left))
    a.room.right = border - gap / 2
    b.room.left = border + gap / 2
  }
  for (const l of row) l.put = fitLabel(l.text, l.x, l.room, l.width)
  const room = (l) => l.room.right - l.room.left
  const [lost] = row.filter((l) => !l.put).sort((a, b) => room(a) - room(b))
  if (lost) shareRow(row.filter((l) => l !== lost))
}

/**
 * Places the labels of one section, so that none is over another: `labels` as `{ text, line, size }` (`line` from
 * `longestLine`, `size` the label's font size), `measure(text, size)`. The answer is each one's `fitLabel`, in the same
 * order. Labels that would touch move apart; when a line has no room for all of them, some are shortened, then not drawn.
 */
export function placeLabels(labels, measure) {
  const all = labels.map(({ text, line, size }) => {
    const width = (s) => measure(s, size)
    const x = (line.left + line.right) / 2
    const alone = fitLabel(text, x, line.room, width)
    const wide = alone ? width(alone.text) : 0
    return { text, line, size, width, x, alone, wide, put: alone, left: alone?.x - wide / 2, right: alone?.x + wide / 2 }
  })
  const drawn = all.filter((l) => l.put).sort((a, b) => a.line.room.left - b.line.room.left || a.line.top - b.line.top)
  for (let i = 0, end; i < drawn.length; i = end) {
    const { line, size } = drawn[i]
    for (end = i + 1; end < drawn.length && drawn[end].line.room.left === line.room.left && drawn[end].line.top - line.top < size;) end++
    shareRow(drawn.slice(i, end).sort((a, b) => a.x - b.x))
  }
  return all.map((l) => l.put)
}
