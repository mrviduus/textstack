import { useState } from 'react'
import { useSharedMaterials } from '../../components/library/FriendMaterials'
import { readItem, writeItem } from '../../lib/safeLocalStorage'

const keyOf = (bookId: string) => `v2reader:friendNotes:${bookId}`

/**
 * ADR-036: the highlights and notes of the friend who shares the open book (`bookId`; null: the reader's own book, or no
 * network). Off until the reader turns them on, for each book on each device. The materials stay in memory only: they
 * are asked for when the book opens, when the network comes back and at each change of the switch.
 */
export function useFriendNotes(bookId: string | null) {
  const [chosen, setChosen] = useState<{ bookId: string; on: boolean } | null>(null)
  const on = !!bookId && (chosen?.bookId === bookId ? chosen.on : readItem(keyOf(bookId)) === '1')
  const materials = useSharedMaterials(bookId, on)
  const choose = (next: boolean) => {
    if (!bookId) return
    writeItem(keyOf(bookId), next ? '1' : '0')
    setChosen({ bookId, on: next })
  }
  return { on, choose, materials }
}
