// Types for labelPlace.mjs (the tests type-check it without allowJs); a change to one must update the other.
export interface Room { left: number; right: number }
interface Box { left: number; top: number; width: number; height: number }
export interface Columns { at(x: number): Room }
export function columnsOf(style: { columnWidth: string; columnGap: string; paddingLeft: string; paddingRight: string }, root: { left: number; width: number }): Columns
export function longestLine(rects: Iterable<Box>, columns: Columns): { left: number; right: number; top: number; bottom: number; room: Room } | null
export function fitLabel(text: string, x: number, room: Room, measure: (text: string) => number): { text: string; x: number } | null
