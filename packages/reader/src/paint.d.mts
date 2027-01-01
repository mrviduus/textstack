type Box = { left: number; right: number; top: number; bottom: number }
export const PAINT_MS: number
export const PAINT_EASE: string
export function paintLines(rects: Iterable<Box>, opts?: { rtl?: boolean; vertical?: boolean }): { x: number; y: number; delay: number }[]
