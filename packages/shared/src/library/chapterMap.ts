/**
 * #1907: the book page as a map of the book. Each top-level chapter of the file's TOC with where the reader is in it,
 * what the assistant worked out there (insights, checkpoints) and the reader's highlights (#1913). What names no
 * chapter of the list (the whole book, or a chapter key this file does not have) goes to the whole book. Platform-free,
 * pure.
 */
import type { Annotation } from '../api/sync'
import { spineIndexOf } from '../reader/localSync'
import { isBookmark } from '../reader/pageStore'

/**
 * A TOC entry as the server keeps it (`book_files.toc`): `fraction` where it starts in the book, `section` the spine
 * file it starts in (absent on a TOC from before #1913).
 */
export interface MapChapter { key: string; title: string; depth: number; fraction: number; section?: number }

/** A highlight of the book page (#1913): its chapter by its anchor's key (an assistant's), or its spine file (a CFI's). */
export interface BookHighlight {
  id: string
  text: string
  note: string | null
  color: string
  chapterKey: string | null
  section: number | null
}

/** The book's live highlights in this file version (no bookmarks), oldest first, as the book page lists them. */
export function bookHighlights(annotations: Annotation[], bookId: string, fileId: string): BookHighlight[] {
  return annotations
    .filter((a) => a.bookId === bookId && a.fileId === fileId && !a.deletedAt && !isBookmark(a))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .flatMap((a): BookHighlight[] => {
      const l = a.locator
      if (l?.scheme === 'epub-cfi' && typeof l.value === 'string') {
        return [{ id: a.id, text: a.selectedText, note: a.noteText ?? null, color: a.color, chapterKey: null, section: spineIndexOf(l.value) }]
      }
      const key = l?.scheme === 'textstack-anchor-v1' ? (l.value as { chapterKey?: unknown } | null)?.chapterKey : undefined
      return typeof key === 'string' ? [{ id: a.id, text: a.selectedText, note: a.noteText ?? null, color: a.color, chapterKey: key, section: null }] : []
    })
}

export type ChapterMark = 'read' | 'here' | 'unread'

export interface ChapterRow<I, C> {
  key: string; title: string; mark: ChapterMark; insights: I[]; checkpoints: C[]; highlights: BookHighlight[]
}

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
  highlights?: BookHighlight[]
}): { chapters: ChapterRow<I, C>[]; wholeBook: { insights: I[]; checkpoints: C[]; highlights: BookHighlight[] } } {
  /** Each entry's top-level chapter: a sub-entry belongs to the last top-level one before it. */
  const topOf = new Map<string, string>()
  const tops: MapChapter[] = []
  for (const e of o.toc) {
    if (e.depth === 0 || tops.length === 0) tops.push(e)
    topOf.set(e.key, tops[tops.length - 1].key)
  }
  // The furthest place when known (a reading screen's jump ahead is no reading); the place itself before that.
  const reached = o.frontier ?? o.at ?? 0
  // The reader on the front matter (a cover before the first chapter) is at the first chapter. Chapters in one file
  // share a start (the TOC knows a file's start only): the first of them is where the reader is.
  let here = o.at === null || o.finished || tops.length === 0 ? -1 : 0
  if (here === 0) tops.forEach((c, i) => { if (c.fraction <= o.at! && c.fraction > tops[here].fraction) here = i })
  const chapters = tops.map((c, i): ChapterRow<I, C> => {
    // Read up to the next start after its own: a chapter that shares its start ends where the next one starts.
    const end = tops.slice(i + 1).find((n) => n.fraction > c.fraction)?.fraction ?? 1
    const mark: ChapterMark = o.finished || (i !== here && end <= reached + EPS) ? 'read' : i === here ? 'here' : 'unread'
    return { key: c.key, title: c.title, mark, insights: [], checkpoints: [], highlights: [] }
  })
  const byKey = new Map(chapters.map((c) => [c.key, c]))
  const wholeBook = { insights: [] as I[], checkpoints: [] as C[], highlights: [] as BookHighlight[] }
  /**
   * The entry a spine file's highlight is under: the first that starts in its own file, else the last that starts in an
   * earlier one. ponytail: the spine file is the precision (a highlight's CFI against each entry's anchor would place it
   * among several chapters of one file); a book with many chapters in one file counts them all under the first.
   */
  const entryOfSection = (sec: number) => {
    const own = o.toc.find((e) => e.section === sec)
    if (own) return own.key
    let found: MapChapter | undefined
    for (const e of o.toc) if (e.section !== undefined && e.section < sec && (!found || e.section >= found.section!)) found = e
    return found?.key
  }
  for (const h of o.highlights ?? []) {
    const key = h.chapterKey ?? (h.section === null ? undefined : entryOfSection(h.section))
    ;(byKey.get(topOf.get(key ?? '') ?? '')?.highlights ?? wholeBook.highlights).push(h)
  }
  for (const x of o.insights) (byKey.get(topOf.get(x.chapterSlug ?? '') ?? '')?.insights ?? wholeBook.insights).push(x)
  for (const x of o.checkpoints) (byKey.get(topOf.get(x.chapterKey ?? '') ?? '')?.checkpoints ?? wholeBook.checkpoints).push(x)
  return { chapters, wholeBook }
}
