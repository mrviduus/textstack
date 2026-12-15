// "Finish book" (#1266): when the hosts show the end-of-book block, and where the page says the book ends. Pure.
import { isServiceTitle } from '../../shared/src/lib/chapterReviewUi'

/**
 * The block shows while the end of the book is on screen (`readRelocate(m).atEnd`, the page's own test: hosts
 * never guess it from the fraction) in a book whose format is known. Every format, CBZ included: a CBZ's
 * completion travels on its `page-name` position (#1188).
 */
export function showsFinishBook({ atEnd, format }) {
  return atEnd === true && typeof format === 'string' && format !== ''
}

/** Landmark types (EPUB 3 `epub:type`, an EPUB 2 guide's `type`) that start back matter. */
const BACK_MATTER = new Set(['backmatter', 'index', 'glossary', 'bibliography', 'acknowledgements', 'acknowledgments',
  'colophon', 'notes', 'rearnotes', 'endnotes', 'afterword'])

/** The service titles, and an Afterword: after the main text, though a reader may still discuss it (#1901). */
const backMatterTitle = (title) => isServiceTitle(title) || /^\s*afterword\s*$/i.test(title)

/**
 * The last section of the book's main text: the book is finished when its end is on screen. Back matter after it
 * (an Index, Notes, an Afterword) does not count, as on a Kindle. `sections` are foliate's (`linear`). `toc` is the
 * flat contents `[{ title, depth, place }]` and `landmarks` `[{ type, place }]`; a place is chapters.mjs `placeOf`
 * (`{ sec, top }`, null when the entry leads nowhere). Back matter starts at a back-matter landmark or at the
 * trailing top-level contents entries with a front/back-matter title, after the last main entry. The last linear
 * section when nothing says where.
 */
export function mainTextEnd({ sections, toc = [], landmarks = [] }) {
  const linear = (i) => sections[i] && sections[i].linear !== 'no'
  const lastLinear = sections.map((_, i) => linear(i)).lastIndexOf(true)
  const top = toc.filter((e) => e.depth === 0)
  let i = top.length
  while (i > 0 && backMatterTitle(top[i - 1].title ?? '')) i--
  // Back matter never starts before the last main chapter: a landmark that says so is wrong.
  const after = top.slice(0, i).reduce((at, e) => Math.max(at, e.place?.sec ?? 0), 0)
  const starts = [
    ...landmarks.filter((l) => l.type?.some((t) => BACK_MATTER.has(t))).map((l) => l.place),
    ...(i > 0 ? top.slice(i).map((e) => e.place) : []),
  ].filter((p) => p && p.sec > after)
  let end = lastLinear
  for (const p of starts) end = Math.min(end, p.top ? p.sec - 1 : p.sec)
  while (end >= 0 && !linear(end)) end--
  return end >= 0 ? end : lastLinear
}
