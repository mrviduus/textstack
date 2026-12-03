import { useEffect, useState } from 'react'
import { capabilitiesFor, grantsApi, type Companion } from '@textstack/shared'
import { useAuth } from '../../context/AuthContext'
import { useTranslation } from '../../hooks/useTranslation'

/**
 * The top line of a shared book (#1763): where the other readers are, "Vasyl · 40%". Percent only. One call per
 * open book. Offline, on an error, or for a book nobody shares it shows nothing: reading never waits for it.
 */
export function Companions({ bookId }: { bookId: string }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const canUseFriends = capabilitiesFor(user ?? null).canUseFriends
  const [companions, setCompanions] = useState<Companion[]>([])

  useEffect(() => {
    setCompanions([])
    if (!canUseFriends) return
    let current = true
    grantsApi.listCompanions(bookId).then((items) => { if (current) setCompanions(items) }, () => {})
    return () => { current = false }
  }, [bookId, canUseFriends])

  const places = companions.flatMap((c) =>
    c.fraction == null ? [] : [t('library.grants.companion', { name: c.name, percent: Math.round(c.fraction * 100) })])
  if (places.length === 0) return null
  return <span className="reader-top-bar__chapter" data-testid="v2-companions">{places.join(', ')}</span>
}
