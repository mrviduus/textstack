/**
 * The transitional reader's places on V2 (M2.7, ADR-031 "Locator schemes"): the legacy progress
 * record (`chapterSlug`, `page:N`, a serialized `TextPosition`) as V2 locators, and back. **Never a CFI from or to a `textstack-*` locator**: an
 * `epub-cfi` (the V2 reader's) has no legacy place, and resumes from `bookFraction`.
 */
import type { Locator } from '../api/sync'
import { parsePdfPageLocator } from './pdfProgress'
import { parseTextPosition } from './textPosition'

/** `SyncLimits.MaxSelectedText`: the longest selection of a highlight. */
export const MAX_SELECTED_TEXT = 4000

/** A legacy progress write's place. */
export interface LegacyPlace {
  chapterSlug: string | null
  locator?: string | null
  positionJson?: string | null
}

/**
 * The place as a V2 position: a PDF page is `pdf-page {"page":N}`; a reflow place is the reader's
 * own `TextPosition` as `textstack-position-v1`. Null: nothing to write (no chapter and no page).
 * ponytail: a place with nothing to quote (the very end of a chapter) goes scroll-only at its start.
 */
export function placeToLocator(place: LegacyPlace): Locator | null {
  const page = parsePdfPageLocator(place.locator)
  if (page != null) return { version: 1, scheme: 'pdf-page', value: { page } }
  if (!place.chapterSlug) return null
  const position = parseTextPosition(place.positionJson)
  const value = position?.chapterSlug === place.chapterSlug ? position : { v: 1, chapterSlug: place.chapterSlug, chapterFraction: 0 }
  return { version: 1, scheme: 'textstack-position-v1', value }
}

/**
 * A stored V2 position as the legacy place, or null for a scheme the transitional reader cannot
 * resolve (`epub-cfi`): the caller resumes from the fraction (`chapterAtFraction`).
 */
export function locatorToPlace(locator: Locator): { chapterSlug: string | null; locator: string | null; positionJson: string | null } | null {
  if (locator.scheme === 'pdf-page') return { chapterSlug: null, locator: `page:${(locator.value as { page: number }).page}`, positionJson: null }
  if (locator.scheme !== 'textstack-position-v1') return null
  const value = locator.value as { chapterSlug: string; anchor?: unknown }
  // A position with an anchor is the TextPosition the reader serialized; scroll-only has none.
  return { chapterSlug: value.chapterSlug, locator: null, positionJson: value.anchor ? JSON.stringify(value) : null }
}
