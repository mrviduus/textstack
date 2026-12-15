/**
 * #1907: the book page as a map of the book. Each top-level chapter of the file's TOC with where the reader is in it,
 * and what the assistant worked out there (insights, checkpoints). What names no chapter of the list (the whole book,
 * or a chapter key this file does not have) goes to the whole book. Platform-free, pure.
 */

/** A TOC entry as the server keeps it (`book_files.toc`): `fraction` where it starts in the book. */
export interface MapChapter { key: string; title: string; depth: number; fraction: number }

export type ChapterMark = 'read' | 'here' | 'unread'

export interface ChapterRow<I, C> { key: string; title: string; mark: ChapterMark; insights: I[]; checkpoints: C[] }

/** A little under the next chapter's start: a frontier at 0.4999 has read a chapter that ends at 0.5. */
const EPS = 1e-4

export function chapterMap<I extends { chapterSlug: string | null }, C extends { chapterKey: string | null }>(o: {
  toc: MapChapter[]
  /** Where the reader is now (0–1); null when never opened. */
  at: number | null
  /** The furthest the reader got (0–1). */
  frontier: number | null
  finished: boolean
  insights: I[]
  checkpoints: C[]
}): { chapters: ChapterRow<I, C>[]; wholeBook: { insights: I[]; checkpoints: C[] } } {
  /** Each entry's top-level chapter: a sub-entry belongs to the last top-level one before it. */
  const topOf = new Map<string, string>()
  const tops: MapChapter[] = []
  for (const e of o.toc) {
    if (e.depth === 0 || tops.length === 0) tops.push(e)
    topOf.set(e.key, tops[tops.length - 1].key)
  }
  const reached = Math.max(o.frontier ?? 0, o.at ?? 0)
  // The reader on the front matter (a cover before the first chapter) is at the first chapter. Chapters in one file
  // share a start (the TOC knows a file's start only): the first of them is where the reader is.
  let here = o.at === null || o.finished || tops.length === 0 ? -1 : 0
  if (here === 0) tops.forEach((c, i) => { if (c.fraction <= o.at! && c.fraction > tops[here].fraction) here = i })
  const chapters = tops.map((c, i): ChapterRow<I, C> => {
    // Read up to the next start after its own: a chapter that shares its start ends where the next one starts.
    const end = tops.slice(i + 1).find((n) => n.fraction > c.fraction)?.fraction ?? 1
    const mark: ChapterMark = o.finished || (i !== here && end <= reached + EPS) ? 'read' : i === here ? 'here' : 'unread'
    return { key: c.key, title: c.title, mark, insights: [], checkpoints: [] }
  })
  const byKey = new Map(chapters.map((c) => [c.key, c]))
  const wholeBook = { insights: [] as I[], checkpoints: [] as C[] }
  for (const x of o.insights) (byKey.get(topOf.get(x.chapterSlug ?? '') ?? '')?.insights ?? wholeBook.insights).push(x)
  for (const x of o.checkpoints) (byKey.get(topOf.get(x.chapterKey ?? '') ?? '')?.checkpoints ?? wholeBook.checkpoints).push(x)
  return { chapters, wholeBook }
}
