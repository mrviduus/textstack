// Types for finishBook.mjs (apps/web type-checks it without allowJs); a change to one must update the other.
export function showsFinishBook(o: { atEnd: boolean; format: string | null | undefined }): boolean
export function mainTextEnd(o: {
  sections: { linear?: string }[]
  toc?: { title?: string | null; depth: number; place: { sec: number; top: boolean } | null }[]
  landmarks?: { type?: string[]; place: { sec: number; top: boolean } | null }[]
}): number
