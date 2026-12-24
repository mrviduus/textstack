import type { Book, UserBookDetailResponse } from '@textstack/shared'
import { shelfBook } from '../../api/sync'
import type { UserBook } from '../../api/userBooks'
import type { LibraryBook } from './hostStorage'
import type { ShelfRow } from './localLibrary'

/**
 * The detail payload for a book whose file is on this device (the V2 local library), so the book's
 * own screen still works with no connection: Read opens the retained file.
 *
 * Deliberately conservative about what it claims. The local library keeps what is needed to READ the
 * book, so description, genre, year, cover and chapters come back empty rather than invented — the
 * screen renders nothing for those, which is the truth. `status: 'Ready'` and `hasFile` are asserted:
 * the file is right here.
 */
export function cachedUserBookDetail(b: LibraryBook): UserBookDetailResponse {
  const at = new Date(b.importedAt).toISOString()
  return {
    id: b.id,
    title: b.title,
    slug: '',
    language: 'en',
    author: b.author || null,
    description: null,
    coverPath: null,
    genre: null,
    publishedYear: null,
    totalWordCount: null,
    status: 'Ready',
    errorMessage: null,
    chapters: [],
    toc: null,
    createdAt: at,
    updatedAt: at,
    completedAt: b.completedAt,
    hasOriginalPdf: false,
    hasFile: true,
  }
}

/**
 * A Library row from the device database (#1532, #2084), with no network: the server's book (`card`) and the place kept
 * here. A book the server's data is not known for has its title, its author and its place. A place with no time of its
 * own dates from the last open.
 */
export function deviceUserBook({ row, card, completedAt, place }: ShelfRow): UserBook {
  const here = row.imported_at !== null
  const at = place ? place.at || row.opened_at || row.imported_at : null
  const createdAt = new Date(row.imported_at ?? 0).toISOString()
  const book: Book = card ?? {
    id: row.id, title: row.title, author: row.author || null, language: null, description: null, genre: null, publishedYear: null, tags: [],
    checkpointSavingEnabled: false, hasCover: false, revision: 0, createdAt, updatedAt: createdAt, removedAt: null, currentFile: null,
  }
  return {
    ...shelfBook(book, {
      completedAt,
      progressPercent: place?.fraction ?? null,
      progressUpdatedAt: at ? new Date(at).toISOString() : null,
      progressChapterSlug: null,
    }),
    // A file on this device is readable, whatever the server holds.
    status: here || row.has_content ? 'Ready' : 'Failed',
    onDevice: here,
  }
}
