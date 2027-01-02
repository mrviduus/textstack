import { useEffect, useMemo, useRef, useState } from 'react'
import type { BookWord } from '@textstack/shared'
import { still } from '../../lib/motion'
import type { HighlightColor, HighlightItem } from '../../../../../packages/reader/src/highlights.mjs'
import { readMarkPlaces, type MarkPlace } from '../../../../../packages/reader/src/markPlaces.mjs'

/** A mark of the reader's in the book: a highlight (its colour) or a saved word (null). */
export interface Mark { id: string; color: HighlightColor | null; text: string }
/** A mark with its place: a dot on the progress bar. */
export type Dot = Mark & MarkPlace
/** A dot on its way from its place on the page to the bar. */
export interface Jump { dot: Dot; from: { x: number; y: number } }

/** How long the thin line shows for a dot, when the bars are hidden. */
const LINE_MS = 1500
const NO_LINE = { ids: new Set<string>(), round: 0 }

interface Options {
  /** The open book's file (its marks' places are this file's), null before its place is restored. */
  book: string | null
  highlights: HighlightItem[]
  /** The saved words of the book; null while they load. */
  words: BookWord[] | null
  /** A card is over the book: a new mark waits for it to close. */
  busy: boolean
  /** The save of this highlight is confirmed. */
  kept: (id: string) => boolean
  /** Asks the page where marks stand (`placeMarks`). */
  ask: (request: string, asks: object[], shown: boolean) => void
  /** A mark made now is kept and its dot has landed (or does not jump at all: no place for it on the screen). */
  onKept?: (mark: Mark) => void
}

/**
 * The dots of the progress bar: each highlight and saved word at its true place in the book. The page finds the places
 * (`mark-places`); a word that it cannot place has no dot. A mark made now jumps to its place, once it is saved and its
 * card is closed; every other one only appears.
 */
export function useMarkDots({ book, highlights, words, busy, kept, ask, onKept }: Options) {
  const [places, setPlaces] = useState<Map<string, MarkPlace>>(new Map())
  const [jumps, setJumps] = useState<Jump[]>([])
  const [landed, setLanded] = useState<string | null>(null)
  /** The marks the thin line shows: those made while it is there, and how many times it started again for them. */
  const [line, setLine] = useState<{ ids: ReadonlySet<string>; round: number }>(NO_LINE)
  /** The marks made now, until the page is asked for them. */
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  const [, setSaves] = useState(0)
  const asked = useRef(new Set<string>())
  /** The requests for marks made now, with those marks. */
  const jumping = useRef(new Map<string, Mark[]>())
  const lineTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(lineTimer.current), [])

  const marks = useMemo(() => new Map<string, Mark & { ask: object }>([
    ...highlights.filter((h) => !h.quotation).map((h) => [h.id, { id: h.id, color: h.color, text: h.text, ask: { id: h.id, cfi: h.cfi } }] as const),
    // A word with no sentence is looked for by itself: found one time in its chapter, it is there.
    ...(words ?? []).map((w) => [w.id, { id: w.id, color: null, text: w.word, ask: { id: w.id, word: w.word, sentence: w.sentence || w.word, chapterKey: w.chapterKey } }] as const),
  ]), [highlights, words])

  // Another book: nothing of the last one's.
  useEffect(() => {
    asked.current = new Set()
    jumping.current = new Map()
    setPlaces(new Map())
    setJumps([])
    setFresh(new Set())
    setLine(NO_LINE)
  }, [book])

  useEffect(() => {
    if (!book) return
    const made = new Set(fresh)
    const send = (ids: string[], now: boolean) => {
      if (!ids.length) return
      const request = crypto.randomUUID()
      if (now) jumping.current.set(request, ids.map((id) => marks.get(id)!))
      for (const id of ids) asked.current.add(id)
      ask(request, ids.map((id) => marks.get(id)!.ask), now)
    }
    const waiting = [...marks.keys()].filter((id) => !asked.current.has(id))
    send(waiting.filter((id) => !made.has(id)), false)
    const ready = busy ? [] : waiting.filter((id) => made.has(id) && (marks.get(id)!.color === null || kept(id)))
    send(ready, true)
    for (const id of made) if (asked.current.has(id)) made.delete(id)
    if (made.size !== fresh.size || [...made].some((id) => !fresh.has(id))) setFresh(made)
    // A mark that is gone and comes back (Restore) is asked again.
    for (const id of asked.current) if (words && !marks.has(id)) asked.current.delete(id)
  })

  return {
    /** The dots on the bar; one still on its way is not there yet. */
    dots: useMemo(() => [...marks.values()].flatMap(({ ask: _, ...m }): Dot[] => {
      const place = places.get(m.id)
      return place && !jumps.some((j) => j.dot.id === m.id) ? [{ ...place, ...m }] : []
    }), [marks, places, jumps]),
    jumps,
    /** The dot that arrived last: it answers with a pulse. */
    landed,
    line,
    /** The page's `mark-places` (untrusted). */
    take: (m: unknown) => {
      const r = readMarkPlaces(m)
      if (!r || r.key !== book) return
      setPlaces((p) => new Map([...p, ...r.places.map((x) => [x.id, x] as const)]))
      const now = jumping.current.get(r.request)
      if (!now) return
      jumping.current.delete(r.request)
      if (r.places.length) setLine((l) => ({ ids: new Set([...l.ids, ...r.places.map((x) => x.id)]), round: l.round + 1 }))
      clearTimeout(lineTimer.current)
      lineTimer.current = setTimeout(() => setLine(NO_LINE), LINE_MS)
      const off = r.places.flatMap((x): Jump[] => {
        const m = marks.get(x.id)
        // Its page is gone from the screen, or the reader wants no motion: the dot is only there.
        return m && x.at && !still() ? [{ dot: { ...x, id: m.id, color: m.color, text: m.text }, from: x.at }] : []
      })
      if (off.length) setJumps((j) => [...j, ...off])
      for (const m of now) if (!off.some((j) => j.dot.id === m.id)) onKept?.(m)
    },
    /** The reader made this mark now: it jumps when it is saved. */
    made: (id: string) => { if (!asked.current.has(id)) setFresh((f) => new Set([...f, id])) },
    /** A save ended: a mark that waits for it is looked at again. */
    saved: () => setSaves((n) => n + 1),
    land: (id: string) => {
      const jump = jumps.find((j) => j.dot.id === id)
      if (jump) onKept?.(jump.dot)
      setJumps((j) => j.filter((x) => x.dot.id !== id))
      setLanded(id)
    },
  }
}
