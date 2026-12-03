import { useEffect, useState } from 'react'
import { catalogApi, type CatalogBook, type WishlistItem } from '@textstack/shared'
import { toggleWanted } from '../../lib/catalog'

/**
 * The "Want to read" list of the reader (a guest has one too), and a toggle per book. The list loads again when
 * `reloadKey` changes. `busy` is the work key of the book whose toggle runs.
 */
export function useWantToRead(reloadKey?: string) {
  const [wanted, setWanted] = useState<WishlistItem[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    catalogApi.listWishlist().then((items) => { if (live) setWanted(items) }, () => {})
    return () => { live = false }
  }, [reloadKey])

  const itemOf = (workKey: string) => wanted.find((i) => i.workKey === workKey) ?? null

  const toggle = async (book: CatalogBook) => {
    setBusy(book.workKey)
    try {
      const item = await toggleWanted(itemOf(book.workKey), book)
      setWanted((list) => [...list.filter((i) => i.workKey !== book.workKey), ...(item ? [item] : [])])
    } catch {
      // The button stays as it was: the reader taps it again.
    } finally {
      setBusy(null)
    }
  }

  return { itemOf, busy, toggle }
}
