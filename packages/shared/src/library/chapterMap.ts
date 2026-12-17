/**
 * #1907: the book page as a map of the book. Each chapter of the file's TOC (`chapterRows`) with where the reader is in it,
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
  /** #1926: the part the chapter is in (a heading above it: its entry's key and title), or null. */
  part: Part | null
}

/**
 * #1926: a part of a book by its title: a heading over its chapters. A part word, then its number: digits, a Roman
 * number or an ordinal word ("Part I", "Book 2: …", "Volume One"; the same words in Russian, matched as data). A title
 * that only starts with the word ("Book reviews") is no part; nor is a section ("Section 1.2" is a technical book's
 * chapter part). Not \b: it knows no Cyrillic letters.
 */
// A Roman number by its own rules (so "Mill" or "Civil" is no number).
const ORDINAL = '(\\d+|(?=[ivxlcdm])m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|' +
  'перв\\S*|втор\\S*|трет\\S*|четв[её]рт\\S*|пят\\S*|шест\\S*|седьм\\S*|восьм\\S*|девят\\S*|десят\\S*)'
const PART = new RegExp(`^\\s*(part|book|volume|часть|книга|том|раздел)\\s+${ORDINAL}(?=[\\s:.,\\-–—]|$)`, 'i')

/**
 * #1926: the rows of the map, each entry's row, and each row's part. The top level of the TOC, but:
 * - a wrapper unwrapped: when the last top entry is the only one with entries under it (two or more) and holds the
 *   larger half of the TOC (the book's own title over its parts, after a cover), its children are the top level;
 * - a part (by its title, `PART`) with entries under it is a heading: its children are the rows (a part in a part:
 *   the inner part's chapters, under the inner part's title).
 * An entry under a row is that row's. A wrapper's or a part's own key is its first chapter's row.
 */
/** #1926: a part of the book, over its chapters: its TOC entry's key (two parts may share a title) and title. */
export interface Part { key: string; title: string }

export function chapterRows(toc: MapChapter[]): { rows: (MapChapter & { part: Part | null })[]; rowOf: Map<string, string> } {
  interface Node { e: MapChapter; kids: Node[] }
  const roots: Node[] = []
  const stack: Node[] = []
  for (const e of toc) {
    const n: Node = { e, kids: [] }
    while (stack.length && stack[stack.length - 1].e.depth >= e.depth) stack.pop()
    ;(stack.length ? stack[stack.length - 1].kids : roots).push(n)
    stack.push(n)
  }
  const size = (n: Node): number => n.kids.reduce((a, k) => a + 1 + size(k), 0)
  const rows: (MapChapter & { part: Part | null })[] = []
  const rowOf = new Map<string, string>()
  const own = (n: Node, row: string) => {
    rowOf.set(n.e.key, row)
    for (const k of n.kids) own(k, row)
  }
  /** The first chapter's row under a wrapper or a part: where its own key's items go. */
  const firstRow = (n: Node): Node => (n.kids.length && (headed.has(n) || unwrapped.has(n)) ? firstRow(n.kids[0]) : n)
  const unwrapped = new Set<Node>()
  let top = roots
  for (;;) {
    const wrapper = top[top.length - 1]
    const all = top.reduce((a, n) => a + 1 + size(n), 0)
    // A part is a heading, never a wrapper.
    // Only after front matter (a cover, a title page: two entries at most): a long last entry (an index of letters) is
    // back matter, not a wrapper.
    if (!wrapper || size(wrapper) < 2 || top.length > 3 || top.some((n) => n !== wrapper && n.kids.length > 0)
      || size(wrapper) * 2 < all || PART.test(wrapper.e.title)) break
    unwrapped.add(wrapper)
    top = [...top.slice(0, -1), ...wrapper.kids]
  }
  const headed = new Set<Node>()
  const add = (n: Node, part: Part | null) => {
    if (PART.test(n.e.title) && n.kids.length > 0) {
      headed.add(n)
      for (const k of n.kids) add(k, { key: n.e.key, title: n.e.title })
      return
    }
    rows.push({ ...n.e, part })
    own(n, n.e.key)
  }
  for (const n of top) add(n, null)
  // A wrapper's or a heading's own key: its first chapter's row. Only those: an entry under a row is that row's.
  for (const n of [...unwrapped, ...headed]) rowOf.set(n.e.key, firstRow(n).e.key)
  return { rows, rowOf }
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
  /** Each entry's row (#1926: a wrapper unwrapped, a part's chapters as rows). */
  const { rows: tops, rowOf: topOf } = chapterRows(o.toc)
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
    return { key: c.key, title: c.title, mark, insights: [], checkpoints: [], highlights: [], part: c.part }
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

/**
 * #1957: the chapter a saved word keeps, from its spine file: the one entry that starts in the file, else the last that
 * starts in an earlier file. Two or more entries in the file: null, because the file alone cannot tell which one holds
 * the word, and a saved chapter is never a guess (D-5). ponytail: the file is the precision; the word's CFI against
 * each entry's anchor would place it among the entries of one file.
 */
export function chapterOfSection(toc: MapChapter[], section: number): string | null {
  const own = toc.filter((e) => e.section === section)
  if (own.length) return own.length === 1 ? own[0].key : null
  let found: MapChapter | undefined
  for (const e of toc) if (e.section !== undefined && e.section < section && (!found || e.section >= found.section!)) found = e
  return found?.key ?? null
}
