// Types for markPlaces.mjs (apps/web type-checks it without allowJs); a change to one must update the other.
export type MarkAsk = { id: string; cfi: string } | { id: string; word: string; sentence: string; chapterKey: string | null }
export interface MarkPlace { id: string; fraction: number; index: number; cfi: string | null; chapter: string; at: { x: number; y: number } | null }
export const MAX_CHAPTER: number
export function readMarkAsks(list: unknown): MarkAsk[]
export function uncut(sentence: string): string
export function readMarkPlaces(m: unknown): { key: string; request: string; places: MarkPlace[] } | null
