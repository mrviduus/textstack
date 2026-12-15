// Types for zoom.mjs (apps/web type-checks it without allowJs); a change to one must update the other.
export type Zoom = 'fit-page' | 'fit-width' | number
export const ZOOM_MIN: number
export const ZOOM_MAX: number
export const ZOOM_STEP: number
export function isZoom(z: unknown): z is Zoom
export function zoomScale(s: number): number
export function zoomStep(scale: number, dir: 1 | -1): number | null
export function zoomKey(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): 'in' | 'out' | 'fit-page' | null
export function readZoom(m: unknown): { zoom: Zoom; percent: number } | null
export function parseZoom(s: string | null | undefined): Zoom | null
