import { catalogApi, type CatalogBook, type CatalogWork, type WishlistItem } from '@textstack/shared'
import type { UserBook } from '../api/userBooks'
import { emitDataChange } from '../lib/dataEvents'

/** The address of a book card. */
export const workPath = (workKey: string) => `/catalog/works/${workKey}`

/** The address of the card of a readers' book that Open Library does not have (#1876). */
export const titlePath = (title: string, author: string | null) =>
  `/catalog/books?${new URLSearchParams(author ? { title, author } : { title })}`

/** Add the book to "Want to read", or take it out. The answer is the new item, or null when it is out. */
export async function toggleWanted(item: WishlistItem | null, book: CatalogBook): Promise<WishlistItem | null> {
  const next = item ? (await catalogApi.removeFromWishlist(item.id), null) : await catalogApi.addToWishlist(book)
  emitDataChange('wishlist')
  return next
}

const same = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

/**
 * The reader's own copy of the work: the same title. A work with an author needs the same author, or a copy with
 * no author. A work with no author needs a copy with no author.
 */
export function ownedCopy(books: UserBook[], work: Pick<CatalogWork, 'title' | 'author'>): UserBook | undefined {
  return books.find((b) => same(b.title, work.title) && (work.author ? !b.author || same(b.author, work.author) : !b.author))
}
