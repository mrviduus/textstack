// What a tap in a book section hands the host: the tapped word's sentence and an external link. DOM
// only, no foliate, so tap.test.ts runs it in jsdom.
import { blockOf, brBetween, sentenceAround, textNodes, textPartsIn } from './text'

/** The tapped word's sentence inside its block (text.ts `blockOf`), by its sentence rule (TR-1). */
export function sentenceOf(node, start, end) {
  return sentenceOfRange(node, start, node, end)
}

/**
 * The block a DOM point is in. `blockOf` starts from the node's parent: an element point starts at the
 * element itself, and a point on <html> or the document is the whole body. Never throws.
 */
function blockAt(node) {
  const doc = node.ownerDocument ?? node
  const root = doc.body ?? doc.documentElement
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
  if (!root || !el || el === root || !root.contains(el)) return root
  return blockOf(node.nodeType === Node.ELEMENT_NODE ? (el.firstChild ?? el) : node, root)
}

/**
 * The sentence around a range (a selection, #1268) inside the start's block. A range ending past that block
 * is taken to the block's end. Boundaries may be element points. '' where there is no text.
 */
export function sentenceOfRange(startNode, start, endNode, end) {
  const block = blockAt(startNode)
  if (!block) return ''
  const nodes = textNodes(block)
  // A <br> between two text nodes is a line break on screen: a space. A PDF's text layer (pdf.js) separates
  // its lines with nothing else, so without it the last word of a line glues to the next line's first.
  const brs = [...block.querySelectorAll('br')]
  const parts = nodes.map((t, k) => (k && brBetween(brs, nodes[k - 1], t) ? ' ' : '') + t.data)
  // Where each node's data starts in the joined text.
  const starts = []
  parts.reduce((n, p, k) => (starts.push(n + p.length - nodes[k].length), n + p.length), 0)
  // Source line breaks are spaces on screen, not sentence ends; one for one, so offsets hold (#1072).
  const text = parts.join('').replace(/\s/g, ' ')
  /** A DOM point's offset in `text`: a text node's own; any other point's at the first text after it (the end past the block). */
  const at = (node, offset) => {
    const i = nodes.indexOf(node)
    if (i >= 0) return starts[i] + offset
    const point = block.ownerDocument.createRange()
    point.setStart(node, offset)
    const k = nodes.findIndex((t) => point.comparePoint(t, 0) >= 0)
    return k < 0 ? text.length : starts[k]
  }
  const a = at(startNode, start)
  return sentenceAround(text, 0, text.length, a, Math.max(a, at(endNode, end))).replace(/ +/g, ' ')
}

/**
 * `range` without its edge whitespace, as the retired reader engine trimmed a selection: a drag from the blank after a
 * heading starts in the next block's text, not at the heading's end. Null when it holds no text.
 */
export function trimRange(range) {
  let first = null
  let last = null
  for (const { node: t, from, to } of textPartsIn(range)) {
    const part = t.data.slice(from, to)
    const a = part.search(/\S/)
    if (a < 0) continue
    first ??= [t, from + a]
    last = [t, from + part.search(/\s*$/)]
  }
  if (!first) return null
  const r = range.cloneRange()
  r.setStart(...first)
  r.setEnd(...last)
  return r
}

/**
 * A box inside a section frame (its document's coordinates) in the page viewport. The fixed-layout renderer
 * scales a pre-paginated page's frame with a CSS `transform: scale()`: the frame's laid-out width against
 * its drawn one is that scale. Used for `word` and `selection`.
 */
export function rectInPage(frame, r) {
  const f = frame.getBoundingClientRect()
  // Only a real transform: an untransformed frame of fractional width (offsetWidth is rounded) is scale 1.
  const scale = frame.offsetWidth && Math.abs(f.width - frame.offsetWidth) > 1 ? f.width / frame.offsetWidth : 1
  const x = f.left + (frame.clientLeft + r.left) * scale
  const y = f.top + (frame.clientTop + r.top) * scale
  return { x: Math.round(x), y: Math.round(y), w: Math.round(r.width * scale), h: Math.round(r.height * scale) }
}

/**
 * The link's absolute URL when the OS may open it, else null. The host hands `openLink` to the OS
 * opener, so a book must not pick the scheme (javascript:, intent:, file:…). Reads the attribute, not
 * `.href`: on an SVG <a> that is an SVGAnimatedString.
 */
export function openableHref(a) {
  const raw = a.getAttribute('href')
  if (raw === null) return null
  try {
    const url = new URL(raw, a.baseURI)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/** How far a point is outside a box, in px (the larger of the two distances); 0: inside. */
export const outsideBy = (r, x, y) => Math.max(r.left - x, x - r.right, r.top - y, y - r.bottom, 0)

/** A finger just past the end of a line is still on it, in px. */
const LINE_END = 4
/** The share of a line's height over and under it that is its own: the gap between two lines, where a label is drawn. */
const LINE_GAP = 0.3
/** Never more than this, in px: a paragraph wholly in a range answers one box, as high as all its lines. */
const LINE_GAP_MAX = 14

/**
 * The drawn thing a tap is on (#2125): `{ item, by }`, `by` how far outside its nearest line the point is, or null.
 * `drawn`: `{ rects }` items in the order they were drawn. The nearest wins; of two as near, the one inside the other
 * (`holds(a, b)`: a holds all of b), else the one drawn last, on top. `vertical`: lines run down the page.
 */
export function nearestHit(drawn, x, y, { vertical = false, holds = () => false } = {}) {
  let hit = null
  for (const item of drawn) {
    for (const r of item.rects) {
      const by = outsideBy(r, x, y)
      const along = vertical ? Math.max(r.top - y, y - r.bottom) : Math.max(r.left - x, x - r.right)
      const thick = vertical ? r.right - r.left : r.bottom - r.top
      if (along > LINE_END || by > Math.max(LINE_END, Math.min(thick * LINE_GAP, LINE_GAP_MAX))) continue
      if (!hit || by < hit.by || (by === hit.by && !holds(item, hit.item))) hit = { item, by }
    }
  }
  return hit
}

/**
 * A point is on a line of text (#2128): on one of its characters' boxes (`rects`), at most `LINE_END` from it along the
 * line, and across it in the line's own height (`lineHeight`, px), so between two lines it is on one of them.
 */
export function isOnLine(rects, x, y, lineHeight, vertical = false) {
  return rects.some((r) => {
    const thick = vertical ? r.right - r.left : r.bottom - r.top
    const gap = Math.max(LINE_END, (lineHeight - thick) / 2 + 1)
    const [w, h] = vertical ? [gap, LINE_END] : [LINE_END, gap]
    return x >= r.left - w && x <= r.right + w && y >= r.top - h && y <= r.bottom + h
  })
}
