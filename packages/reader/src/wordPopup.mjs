// The word popup and the selection toolbar (#1269): the hosts' read of `word` and `opened.lang`, and what a page
// message does to what is open. Pure, both hosts. The page renders untrusted book content: a host takes a word only
// through `readWord`, a language only through `readLang`.
import { MAX_SELECTION_CFI, MAX_SELECTION_INDEX, MAX_SELECTION_SENTENCE, readRect } from './selection.mjs'
import { tapAction } from './tapZone.mjs'

/** A saved word or phrase at its longest (wordMarks.mjs `MAX_WORD`, the server's cap). */
export const MAX_WORD = 200

/** A host's read of `word`: `{ index, word, sentence, cfi, rect }` fresh, `saved` for a saved one, or null (dropped). Never throws. */
export function readWord(m) {
  if (!m || typeof m !== 'object' || m.type !== 'word') return null
  const { index, word, sentence, cfi } = m
  if (!Number.isInteger(index) || index < 0 || index > MAX_SELECTION_INDEX) return null
  if (typeof word !== 'string' || word.length > MAX_WORD || !/\S/.test(word)) return null
  if (typeof sentence !== 'string' || sentence.length > MAX_SELECTION_SENTENCE) return null
  if (cfi !== null && !(typeof cfi === 'string' && cfi.length <= MAX_SELECTION_CFI && cfi.startsWith('epubcfi('))) return null
  const rect = readRect(m.rect)
  return rect && { index, word, sentence, cfi, rect, ...(m.saved === true && { saved: true }) }
}

/**
 * `opened.lang`: the book's language as its two-letter primary subtag, lower case (`en` of `en-GB`), or null: missing,
 * not a language tag, or a three-letter code (`eng`, `fre`, `und`): the translate service and the reader's native
 * language are two-letter, so `eng` would read as another language than `en` (en→en instead of definition mode).
 * The host falls back to its own default (the legacy readers': web `en`, Android the app's).
 */
export function readLang(m) {
  const l = m?.lang
  return typeof l === 'string' && /^[a-z]{2}([-_][a-z0-9]{1,8})*$/i.test(l) ? l.slice(0, 2).toLowerCase() : null
}

/**
 * What a page event does to what is open (`popup`: null, `{ kind: 'word', …readWord }` or `{ kind: 'selection',
 * …readSelection }`) and to the chrome (`turn`: tapZone's 'prev' / 'next' / 'toggle', or null). `zone`: tapAction's
 * `{ width, flow, dir }`. Events: `{ type: 'word', word }`, `{ type: 'tap', x, text? }`, `{ type: 'selection', selection }`,
 * `{ type: 'selection-changing' }`, `{ type: 'selection-cleared' }`, `{ type: 'moved' }` (a relocate with `moved`), `{ type: 'highlight', highlight }`
 * (#1312: a tap on a drawn highlight, `readHighlightTap`'s; its popup is the highlight editor).
 * - A saved word opens its popup anywhere on the page, replacing what was open (#2128, the gesture contract).
 * - A word that is not saved comes from a fixed layout only: on an edge in paginated flow it turns the page, else it opens its popup.
 * - A tap closes what is open; an edge still turns, a centre tap does nothing more (it was the dismissal). A tap on text
 *   (`text`) is a centre tap wherever it lands: it never turns the page.
 * - A selection replaces what is open (a double-click on a saved word is `word`, then `selection`).
 * - `selection-changing` marks the open selection `changing` until the next `selection` (#2127: the card is hidden).
 * - `selection-cleared` closes the toolbar, never a word popup; a move closes a word popup (its word left the
 *   place it points at) and, in paginated flow, the highlight editor (#2126: its highlight left the screen; the host
 *   writes the note). Never the toolbar (the page sends the selection again where it moved, or clears it), never the
 *   editor in scrolled flow (a small scroll is no goodbye).
 * - A highlight tapped opens its editor, replacing what was open: anywhere on the page, an edge too (#2125).
 */
export function popupStep(popup, e, zone) {
  switch (e.type) {
    case 'word': {
      const { x, w } = e.word.rect
      const turn = e.word.saved ? 'toggle' : tapAction({ ...zone, x: x + w / 2 })
      return turn === 'toggle' ? { popup: { kind: 'word', ...e.word }, turn: null } : { popup: null, turn }
    }
    case 'highlight':
      return { popup: { kind: 'highlight', ...e.highlight }, turn: null }
    case 'tap': {
      const turn = e.text ? 'toggle' : tapAction({ ...zone, x: e.x })
      return { popup: null, turn: popup && turn === 'toggle' ? null : turn }
    }
    case 'selection':
      return { popup: { kind: 'selection', ...e.selection }, turn: null }
    case 'selection-changing':
      return { popup: popup?.kind === 'selection' ? { ...popup, changing: true } : popup, turn: null }
    case 'selection-cleared':
      return { popup: popup?.kind === 'selection' ? null : popup, turn: null }
    case 'moved':
      return { popup: popup?.kind === 'word' || (popup?.kind === 'highlight' && zone.flow === 'paginated') ? null : popup, turn: null }
  }
  return { popup, turn: null }
}
