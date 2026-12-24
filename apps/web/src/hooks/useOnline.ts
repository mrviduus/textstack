import { useEffect, useState } from 'react'
import type { UserBook } from '../api/userBooks'

export function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )

  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])

  return online
}

/** #2084: the book cannot open now: its file is not on this device, and there is no network. Never on the web. */
export function useNeedsNetwork(book: Pick<UserBook, 'onDevice'>): boolean {
  return !useOnline() && book.onDevice === false
}
