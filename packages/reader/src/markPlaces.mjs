// The marks on the host's progress bar: the host asks where each highlight and saved word stands (`placeMarks`), the page
// answers (`mark-places`). The readers of both. Pure, page and host.
import { isCfi } from './selection.mjs'
import { MAX_LIST, isId } from './highlights.mjs'
import { NO_SPACES } from './quoteFind.mjs'

const str = (v, max) => typeof v === 'string' && v.length <= max
const MAX_TEXT = 1000
/** A chapter's name in an answer: shown as text, cut here. */
export const MAX_CHAPTER = 200

/** The well-formed asks of `list`: `{ id, cfi }` (a highlight) or `{ id, word, sentence, chapterKey }` (a saved word). */
export function readMarkAsks(list) {
  return (Array.isArray(list) ? list.slice(0, MAX_LIST) : []).flatMap((m) => {
    if (!m || !isId(m.id)) return []
    if (isCfi(m.cfi)) return [{ id: m.id, cfi: m.cfi }]
    return str(m.word, MAX_TEXT) && str(m.sentence, MAX_TEXT) ? [{ id: m.id, word: m.word, sentence: m.sentence, chapterKey: str(m.chapterKey, 100) ? m.chapterKey : null }] : []
  })
}

/**
 * A kept sentence as the book has it: text.ts `sentenceAround` cuts a long one and puts "..." there, often in the middle
 * of a word, so that word goes too. Scripts with no spaces between words lose the dots only.
 */
export const uncut = (sentence) => sentence.trim().replace(CUT_START, '').replace(CUT_END, '')
const PART = `(?:(?!${NO_SPACES.source})\\S)*`
const CUT_START = new RegExp(`^(?:\\.{3}|…)${PART}\\s*`, 'u')
const CUT_END = new RegExp(`\\s*${PART}(?:\\.{3}|…)$`, 'u')

/**
 * The host's read of `mark-places`: `{ key, request, places }`, null for a malformed message, a malformed place dropped.
 * `fraction`: of the book, 0 to 1. `cfi`: where a jump goes. `at`: the end of the
 * mark on screen now (page-viewport px), null when it is not there.
 */
export function readMarkPlaces(m) {
  if (!m || typeof m !== 'object' || m.type !== 'mark-places' || typeof m.key !== 'string' || !str(m.request, 64) || !Array.isArray(m.places)) return null
  const px = (v) => Number.isFinite(v) && Math.abs(v) <= 100000
  const places = m.places.slice(0, MAX_LIST).flatMap((p) => (p && isId(p.id) && isCfi(p.cfi) && p.fraction >= 0 && p.fraction <= 1 && Number.isInteger(p.index) && p.index >= 0
    ? [{ id: p.id, fraction: p.fraction, index: p.index, cfi: p.cfi, chapter: str(p.chapter, MAX_CHAPTER) ? p.chapter : '', at: p.at && px(p.at.x) && px(p.at.y) ? { x: p.at.x, y: p.at.y } : null }]
    : []))
  return { key: m.key, request: m.request, places }
}
