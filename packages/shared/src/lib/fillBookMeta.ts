/**
 * #1426: a book already in the library gets the details its upload left out (title, author, language, description,
 * cover), read from its file by the reader page when it is opened. Once: a book still on revision 1 (never edited)
 * gets its cover, then one PATCH that takes it to revision 2. An edited book (#1917: a description written before the
 * first open) gets only what is still empty (author, language, cover), never over the reader's words. Both hosts
 * call it beside the open, never in its way: it never throws.
 * ponytail: an edited book whose file has no author asks the page each open; mark it done if that shows in a profile.
 */
import * as syncApi from '../api/sync'
import type { Book, PatchBook } from '../api/sync'
import { jpegBytes, type FileDetails } from '../api/upload'
import { clip, storable } from '../reader/textAnchor'
import { bookTitle, titleFromFileName } from './bookTitle'

/** What an upload titled a book from its file name: the whole name (Android), the name without its extension (web before #1427), the cleaned name. */
const fileNameTitles = (name: string) => [clip(name, 500), clip(name.replace(/\.[a-z0-9]+$/i, '').trim() || name, 500), titleFromFileName(name)]

/**
 * The server book with these bytes as its current file, filled from `describe` (the page's read of the open book)
 * when it still needs it. Null when nothing was sent: not found, edited, nothing missing, describe failed, or any error
 * (a `stale_revision` too: someone edited it first). A failed cover stops before the PATCH: the next open tries again.
 */
export async function fillBookMeta(sha256: string, describe: () => Promise<FileDetails | null>): Promise<Book | null> {
  try {
    const sha = sha256.toLowerCase()
    const book = await syncApi.findBySha256(sha)
    const file = book?.currentFile
    if (!book || book.removedAt || file?.sha256.toLowerCase() !== sha) return null
    const fresh = book.revision === 1
    const defaultTitle = fresh && fileNameTitles(file.originalName).includes(book.title)
    if (!defaultTitle && book.author && book.language && (book.description || !fresh) && book.hasCover) return null
    const { meta, cover } = (await describe()) ?? {}
    if (!meta) return null
    if (!book.hasCover && cover) await syncApi.putCover(book.id, jpegBytes(cover), 'image/jpeg')
    // Only what is missing; nothing missing but the cover is still one PATCH (an empty one bumps the revision): done for good.
    const patch: PatchBook = { expectedRevision: book.revision }
    // The file's words cleaned as at the upload (#1909): a NUL would fail the PATCH on every open.
    const title = clip(bookTitle(storable(meta.title ?? ''), file.originalName), 500)
    const author = storable(meta.author ?? '')
    const language = storable(meta.lang ?? '')
    const description = storable(meta.description ?? '')
    if (defaultTitle && title !== book.title) patch.title = title
    if (!book.author && author) patch.author = author
    if (!book.language && language) patch.language = language
    if (fresh && !book.description && description) patch.description = description
    // An edited book: no PATCH with nothing in it (each would raise the revision).
    if (!fresh && Object.keys(patch).length === 1) return null
    return await syncApi.patchBook(book.id, patch)
  } catch {
    return null
  }
}
