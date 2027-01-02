// #1903: where a quotation (a highlight saved with its words only, as an assistant saves one) stands in a section. Pure.
import { foldText } from './store.mjs'

const WORD = /[\p{L}\p{N}]/u
/** Scripts written without spaces between words: no whole-word rule there. */
export const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

/**
 * A finder over one section's text nodes (`strs`, their strings in order): `text` → the first place its words stand,
 * as text-node indexes and offsets, or null. Compared folded (`foldText`): no whitespace, one kind of quote mark and
 * dash, so "Amazon's" finds "Amazon’s" and one quotation can span paragraphs. A match starts and ends on whole words
 * ("art" is not in "heart") and on whole characters (never on one dot of a "…"). `from`: a place in the folded text to
 * search from; the answer's `at` and `end` are such places (the match's start and end).
 */
export function quoteFinder(strs) {
  const text = strs.join('')
  let folded = ''
  /** Folded character k: its character's place in `text`, and if it is the first and the last that character folds to. */
  const at = []
  for (let p = 0; p < text.length; p++) {
    const f = foldText(text[p])
    for (let j = 0; j < f.length; j++) {
      folded += f[j]
      at.push({ p, first: j === 0, last: j === f.length - 1 })
    }
  }
  /** Where each node starts in `text`. */
  const starts = []
  strs.reduce((p, str) => (starts.push(p), p + str.length), 0)
  /** The character next to `p` in the same text node (a soft hyphen passed over), or '' at the node's edge: a block's edge is a word's. */
  const near = (p, step) => {
    const i = starts.findLastIndex((x) => x <= p)
    let q = p + step
    while (text[q] === '\u00AD') q += step
    return q >= starts[i] && q < starts[i] + strs[i].length ? text[q] : ''
  }
  const wordEdge = (c, p, step) => !WORD.test(c) || NO_SPACES.test(c) || !WORD.test(near(p, step))
  /** A place in `text` as a text-node index and offset; an end offset may be the node's length. */
  const nodeAt = (p, end) => {
    let i = 0
    while (p > strs[i].length || (!end && p === strs[i].length && i < strs.length - 1)) p -= strs[i++].length
    return [i, p]
  }
  return (quote, from = 0) => {
    const want = foldText(quote ?? '')
    if (!want) return null
    for (let k = folded.indexOf(want, from); k >= 0; k = folded.indexOf(want, k + 1)) {
      const a = at[k]
      const b = at[k + want.length - 1]
      if (!a.first || !b.last) continue
      if (!wordEdge(want[0], a.p, -1) || !wordEdge(want[want.length - 1], b.p, 1)) continue
      const [startIndex, startOffset] = nodeAt(a.p, false)
      const [endIndex, endOffset] = nodeAt(b.p + 1, true)
      return { startIndex, startOffset, endIndex, endOffset, at: k, end: k + want.length }
    }
    return null
  }
}
