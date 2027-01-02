import { useState } from 'react'
import { readItem, writeItem } from '../../lib/safeLocalStorage'

/** What is new in the side menu: the words and the highlights that the reader made and has not looked at there. */
export type UnseenKind = 'words' | 'highlights'
export type Unseen = Record<UnseenKind, string[]>

const KEY = 'reader.unseen'
const NONE: Unseen = { words: [], highlights: [] }
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : [])

function readAll(): Record<string, Unseen> {
  try {
    const all: unknown = JSON.parse(readItem(KEY) ?? '{}')
    if (!all || typeof all !== 'object' || Array.isArray(all)) return {}
    return Object.fromEntries(Object.entries(all).map(([book, u]) => [book, { words: ids(u?.words), highlights: ids(u?.highlights) }]))
  } catch { return {} }
}

/** Kept on this device for each book file, so it waits for the reader until the next time too. `book`: null before a book is open. */
export function useUnseen(book: string | null) {
  const [all, setAll] = useState(readAll)
  const change = (next: (u: Unseen) => Unseen) => {
    if (!book) return
    setAll((was) => {
      const { [book]: now = NONE, ...rest } = was
      const u = next(now)
      const out = u.words.length + u.highlights.length ? { ...rest, [book]: u } : rest
      writeItem(KEY, JSON.stringify(out))
      return out
    })
  }
  return {
    unseen: (book && all[book]) || NONE,
    add: (kind: UnseenKind, id: string) => change((u) => (u[kind].includes(id) ? u : { ...u, [kind]: [...u[kind], id] })),
    seen: (kind: UnseenKind) => change((u) => ({ ...u, [kind]: [] })),
  }
}
