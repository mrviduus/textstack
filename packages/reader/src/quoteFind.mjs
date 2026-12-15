// #1903: where a quotation (a highlight saved with its words only, as an assistant saves one) stands in a section. Pure.
import { foldText } from './store.mjs'

const WORD = /[\p{L}\p{N}]/u

/**
 * A finder over one section's text nodes (`strs`, their strings in order): `text` → the first place its words stand,
 * as text-node indexes and offsets, or null. Compared folded (`foldText`): no whitespace, one kind of quote mark and
 * dash, so "Amazon's" finds "Amazon’s" and one quotation can span paragraphs. A match starts and ends on whole words
 * ("art" is not in "heart") and on whole characters (never on one dot of a "…").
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
  /** A place in `text` as a text-node index and offset; an end offset may be the node's length. */
  const nodeAt = (p, end) => {
    let i = 0
    while (p > strs[i].length || (!end && p === strs[i].length && i < strs.length - 1)) p -= strs[i++].length
    return [i, p]
  }
  return (quote) => {
    const want = foldText(quote ?? '')
    if (!want) return null
    for (let k = folded.indexOf(want); k >= 0; k = folded.indexOf(want, k + 1)) {
      const a = at[k]
      const b = at[k + want.length - 1]
      if (!a.first || !b.last) continue
      if (WORD.test(want[0]) && WORD.test(text[a.p - 1] ?? '')) continue
      if (WORD.test(want[want.length - 1]) && WORD.test(text[b.p + 1] ?? '')) continue
      const [startIndex, startOffset] = nodeAt(a.p, false)
      const [endIndex, endOffset] = nodeAt(b.p + 1, true)
      return { startIndex, startOffset, endIndex, endOffset }
    }
    return null
  }
}
