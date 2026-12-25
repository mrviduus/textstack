// What the reader chrome needs from the page (#1263, #1264): where a tap landed, the book's reading direction,
// the navigation keys pressed inside a section. The page side (`navKey`) and the hosts' readers, pure: the page
// renders untrusted book content, so a host takes only what these return.
import { MAX_SELECTION_PX, isCfi } from './selection.mjs'

/** The keys a section may forward (`key` message), as sent. Closed list. */
export const NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Space', 'Escape']
/** `KeyboardEvent.key` → what is sent: the space bar's key is ' '. */
const BY_EVENT_KEY = new Map(NAV_KEYS.map((k) => [k === 'Space' ? ' ' : k, k]))

/**
 * The `key` message for a keydown, or null: not on the list, a modifier held, an arrow with Shift (it extends a
 * selection), or pressed on anything but the document itself: a focused control, link, summary, media or field
 * of the book keeps its own keys. `repeat`: the key is held (auto-repeat).
 */
export function navKey(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return null
  const key = BY_EVENT_KEY.get(e.key)
  if (!key || (e.shiftKey && key.startsWith('Arrow'))) return null
  const t = e.target
  const doc = t?.ownerDocument
  if (!doc || (t !== doc.body && t !== doc.documentElement) || t.closest('[contenteditable]:not([contenteditable="false"])')) return null
  return { type: 'key', key, shift: !!e.shiftKey, repeat: !!e.repeat }
}

const coord = (v) => typeof v === 'number' && v >= -MAX_SELECTION_PX && v <= MAX_SELECTION_PX

/** A host's read of `tap`: `{ x, y }` in page-viewport px, `text` when it is on text (#2128), or null (dropped). Never throws. */
export function readTap(m) {
  if (m?.type !== 'tap' || !coord(m.x) || !coord(m.y)) return null
  return { x: m.x, y: m.y, ...(m.text === true && { text: true }) }
}

/** `opened.dir`: 'rtl' or 'ltr'; anything else is null (the host's default, left to right). */
export function readDir(m) {
  return m?.dir === 'rtl' || m?.dir === 'ltr' ? m.dir : null
}

/** A host's read of `key`: `{ key, shift, repeat }` for a key on the list, or null (dropped). Never throws. */
export function readKey(m) {
  if (m?.type !== 'key' || !NAV_KEYS.includes(m.key) || typeof m.shift !== 'boolean' || typeof m.repeat !== 'boolean') return null
  return { key: m.key, shift: m.shift, repeat: m.repeat }
}

/**
 * What a key does, for both hosts: the arrows by the direction the book pages in (ArrowLeft is the next page
 * right to left), PageUp and Shift+Space back, PageDown and Space on, Escape the bars. Null for anything else.
 */
export function keyAction({ key, shift, dir }) {
  if (key === 'ArrowLeft') return dir === 'rtl' ? 'next' : 'prev'
  if (key === 'ArrowRight') return dir === 'rtl' ? 'prev' : 'next'
  if (key === 'PageUp') return 'prev'
  if (key === 'PageDown') return 'next'
  if (key === 'Space') return shift ? 'prev' : 'next'
  if (key === 'Escape') return 'bars'
  return null
}

/** The cap on the TOC label the chrome renders. */
const MAX_TOC_LABEL = 200
const MAX_BOOK_WORDS = 100_000_000
const count = (v) => Number.isInteger(v) && v >= 0 && v <= 100_000

/** The page's `relocate.cause` values (#1313); `readRelocate` takes nothing else. */
const CAUSES = ['turn', 'nav', 'layout']

/**
 * A host's read of `relocate` for what the chrome shows and follows (never throws): `fraction` in [0, 1], `index`
 * and `sections` whole numbers ≤ 100,000, else null; `toc` a string cut to 200, else ''; `tocIndex` (the current entry's index in
 * `opened.toc`, #1261) a whole number ≤ 100,000, else null (the host still checks it against its list); `dir` through `readDir`;
 * `moved` (the reader moved the place, the page's save rule) and `atEnd` (the end of the book is on screen,
 * #1266) true only when exactly `true`; `sectionEnd` (the book fraction where the shown section ends) in [0, 1] and
 * `words` (the page's estimate of the book's length, #1262) a whole number in 1..100,000,000, else null.
 * `cause` (#1313, what moved the place): `turn` the reader's own turn (a swipe, a scroll, a tap or key turn,
 * `prev()`/`next()`; across a section in paginated flow only: scrolled flow's crossing is `layout`), `nav` the landing
 * of a navigation (a `goTo`, chosen or not, a restore, `section()`, a followed link), `layout` anything that did not
 * move the place (a re-layout, the same place again); any other value, or none, is `layout`.
 * The position code (sync, ADR-019) keeps reading the message as before.
 */
export function readRelocate(m) {
  if (m?.type !== 'relocate') return null
  const f = m.fraction
  return {
    fraction: typeof f === 'number' && f >= 0 && f <= 1 ? f : null,
    index: count(m.index) ? m.index : null,
    sections: count(m.sections) ? m.sections : null,
    toc: typeof m.toc === 'string' ? m.toc.slice(0, MAX_TOC_LABEL) : '',
    tocIndex: count(m.tocIndex) ? m.tocIndex : null,
    dir: readDir(m),
    moved: m.moved === true,
    cause: CAUSES.includes(m.cause) ? m.cause : 'layout',
    atEnd: m.atEnd === true,
    sectionEnd: typeof m.sectionEnd === 'number' && m.sectionEnd >= 0 && m.sectionEnd <= 1 ? m.sectionEnd : null,
    words: Number.isInteger(m.words) && m.words > 0 && m.words <= MAX_BOOK_WORDS ? m.words : null,
    // #1930: the place to come back to after a jump, and the pages of the bottom bar.
    cfi: typeof m.cfi === 'string' && isCfi(m.cfi) ? m.cfi : null,
    ...(count(m.pages) && m.pages > 0 && count(m.page) && m.page >= 1 && m.page <= m.pages ? { page: m.page, pages: m.pages } : { page: null, pages: null }),
  }
}

/** A relocate this soon after one a bar button caused keeps the bars up (a landing can relocate more than once). */
export const HOST_MOVE_GRACE_MS = 1000

/**
 * What the reader's move of the place does to the bars: 'hide', 'show' or null (no change).
 * A move (the page's `moved`: a swipe, a scroll, a turn) hides the bars, in either flow, unless a bar button (or
 * the taken offer) just moved it: the bars stay under the finger. One exception: in scrolled flow, a scroll back
 * up (`back`) shows them, as in a web page (#1855).
 */
export function barsOnRelocate({ moved, msSinceHostMove, scrolled, back }) {
  if (!moved) return null
  if (scrolled && back) return 'show'
  return msSinceHostMove < HOST_MOVE_GRACE_MS ? null : 'hide'
}

/**
 * The host's own moves the page counts as the reader's (a bar button's `prev()`/`next()`, a chosen `goTo`):
 * `start()` when it calls the page; `onRelocate(now)` per relocate gives the ms since that move landed: 0 for the
 * first relocate after `start()`, however late it comes.
 */
export function createHostMoves() {
  let pending = false
  let at = -Infinity
  return {
    start() { pending = true },
    onRelocate(now) {
      if (pending) {
        pending = false
        at = now
      }
      return now - at
    },
  }
}

/** #1265: a host's read of `lightbox`: true (an image is shown full screen in the page), false (closed), or null (dropped). */
export function readLightbox(m) {
  return m?.type === 'lightbox' && typeof m.open === 'boolean' ? m.open : null
}

/** Page messages acted on with no book on screen: a `tap`, `key`, `word`, `selection` or `highlight-tap` from the hidden page is dropped. */
export function takenWithoutBook(type) {
  return type !== 'tap' && type !== 'key' && type !== 'word' && type !== 'selection' && type !== 'highlight-tap'
}

/** #1933: a host's read of `goto-landed` (a jump of the host's, by its id, landed or not): `{ id, ok }`, or null. */
export function readLanded(m) {
  return m?.type === 'goto-landed' && typeof m.id === 'string' && m.id.length > 0 && m.id.length <= 64 && typeof m.ok === 'boolean' ? { id: m.id, ok: m.ok } : null
}
