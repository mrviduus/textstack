/**
 * #2126: the notes the reader typed that the server has not confirmed. Kept in localStorage at every keystroke, in the
 * same tick, so a stopped app, a lost network or a sign-in again costs nothing. A draft goes in two ways only: the
 * server holds that exact note, or the reader discards it.
 *
 * A draft belongs to an account, a book (its bytes' sha256: a re-key of the book's id changes nothing) and a highlight.
 * Every read names the account, so no other account's drafts are ever returned. A sign-out leaves them here.
 */

export interface NoteDraft {
  account: string
  book: string
  /** The highlight's id. */
  id: string
  /** What the reader typed; null: the note cleared. */
  note: string | null
  /** The note the server held when the reader began to type. */
  base: string | null
  /** What was sent of this draft: found on the server, it is ours and not another device's. */
  sent?: (string | null)[]
  /** Another device changed the note (or deleted its highlight) meanwhile: only the reader decides about this one. */
  conflict?: true
  at: number
}

const KEY = 'reader.noteDrafts'
/** Drafts of a reader with no account yet (Android reads without one). */
export const NO_ACCOUNT = 'local'

/** The drafts while localStorage takes no write (full, or blocked): kept for as long as the app runs, never dropped in silence. */
let memory: NoteDraft[] | null = null
const read = (): NoteDraft[] => {
  if (memory) return memory
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((d) => d && typeof d.id === 'string' && typeof d.account === 'string') : []
  } catch {
    return []
  }
}
const write = (list: NoteDraft[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
    memory = null
  } catch (e) {
    console.warn('[drafts] a note is kept in memory only:', e)
    memory = list
  }
}
/** A guest that became an account: a session opened as the guest writes on under the account. A guest's id is never used again. */
const became = new Map<string, string>()
const who = (account: string) => became.get(account) ?? account
const isOf = (account: string, id: string) => (d: NoteDraft) => d.account === who(account) && d.id === id
const isOpen = (account: string, id: string) => (d: NoteDraft) => !d.conflict && isOf(account, id)(d)

/** The account's drafts in one book, or in every book. */
export const draftsOf = (account: string, book?: string) => read().filter((d) => d.account === who(account) && (book === undefined || d.book === book))
export const hasDrafts = () => read().length > 0
export const hasConflict = (account: string, id: string) => read().some((d) => !!d.conflict && isOf(account, id)(d))
export const draftOf = (account: string, id: string) => read().find(isOpen(account, id))

/** The note as typed now. `base` counts for a new draft only. Back at the base with nothing sent: no draft. */
export function putDraft(account: string, book: string, id: string, note: string | null, base: string | null) {
  const list = read()
  const was = list.find(isOpen(account, id))
  if (was?.note === note) return
  const rest = list.filter((d) => d !== was)
  const from = was ? was.base : base
  if (note !== from || was?.sent !== undefined) rest.push({ ...was, account: who(account), book, id, note, base: from, at: Date.now() })
  write(rest)
}

/** `note` is on its way to the server (or, on Android, to the device database). */
export function draftSent(account: string, id: string, note: string | null) {
  const list = read()
  const d = list.find(isOpen(account, id))
  if (!d || d.sent?.includes(note)) return
  d.sent = [...(d.sent ?? []), note]
  write(list)
}

/** The server holds `note`: the draft of it is done. One typed further stays, with this note as its base. */
export function draftConfirmed(account: string, id: string, note: string | null) {
  const list = read()
  const d = list.find(isOpen(account, id))
  if (!d) return
  if (d.note !== note) {
    d.base = note
    delete d.sent
  }
  write(d.note === note ? list.filter((x) => x !== d) : list)
}

/**
 * What the server's `note` means for a draft: nothing new for it, or another device's change. The base with more typed after
 * it, all of which the draft holds: nothing of it is lost (another tab sent the first half of what is typed here).
 */
export const isOurs = (d: Pick<NoteDraft, 'note' | 'base' | 'sent'>, note: string | null) =>
  note === d.base || note === d.note || !!d.sent?.includes(note) || 
  (!!note && !!d.note?.startsWith(note) && note.startsWith(d.base ?? '') && note.length > (d.base ?? '').length)

/** The draft waits for the reader's decision. The same text waiting already is one entry. */
export function draftConflicts(account: string, book: string, id: string, sent: string | null) {
  const list = read()
  const open = list.find(isOpen(account, id))
  // Typed on since the write that lost: the newest text is the one to keep.
  const note = open ? open.note : sent
  const rest = list.filter((d) => d !== open)
  if (note !== null && !rest.some((d) => isOf(account, id)(d) && d.note === note)) {
    // A longer version of a text that waits already (the reader typed on) takes its place.
    rest.splice(0, rest.length, ...rest.filter((d) => !(isOf(account, id)(d) && d.note && note.startsWith(d.note))))
    rest.push({ account: who(account), book, id, note, base: open?.base ?? null, at: open?.at ?? Date.now(), conflict: true })
  }
  write(rest)
}

/** The reader discards: one waiting draft, or (no `d`) everything of a highlight they delete. */
export function discardDraft(account: string, id: string, d?: NoteDraft) {
  write(read().filter((x) => !isOf(account, id)(x) || (d && !(x.conflict && x.note === d.note))))
}

/** `id_conflict`: the highlight has a new id. */
export function rekeyDrafts(account: string, from: string, to: string) {
  write(read().map((d) => (isOf(account, from)(d) ? { ...d, id: to } : d)))
}

/** A guest's drafts, or those of a reader with no account, go with them to the account they sign in to. */
export function moveDrafts(from: string, to: string) {
  if (from === to) return
  if (from !== NO_ACCOUNT) became.set(from, to)
  const list = read()
  if (list.some((d) => d.account === from)) write(list.map((d) => (d.account === from ? { ...d, account: to } : d)))
}

/** The account is deleted: so are its drafts. */
export const forgetDrafts = (account: string) => write(read().filter((d) => d.account !== account))
