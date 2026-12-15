// #1903: where a quotation (a highlight saved with its words only, as an assistant saves one) stands in a section. Pure.
import { foldText } from './store.mjs'

/**
 * A finder over one section's text nodes (`strs`, their strings in order): `text` → the first place its words stand,
 * as text-node indexes and offsets, or null. Compared folded (`foldText`): no whitespace, one kind of quote mark and
 * dash, so "Amazon's" finds "Amazon’s" and one quotation can span paragraphs.
 */
export function quoteFinder(strs) {
  let folded = ''
  /** Folded character k comes from node `at[k][0]`, offset `at[k][1]`. */
  const at = []
  strs.forEach((s, i) => {
    for (let o = 0; o < s.length; o++) for (const c of foldText(s[o])) { folded += c; at.push([i, o]) }
  })
  return (text) => {
    const want = foldText(text ?? '')
    const k = want ? folded.indexOf(want) : -1
    if (k < 0) return null
    const [startIndex, startOffset] = at[k]
    const [endIndex, last] = at[k + want.length - 1]
    return { startIndex, startOffset, endIndex, endOffset: last + 1 }
  }
}
