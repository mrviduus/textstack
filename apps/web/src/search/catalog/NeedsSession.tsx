import type { ReactNode } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useTranslation } from '../../hooks/useTranslation'
import { EmptyState } from '../../components/EmptyState'

/** The catalog asks the API, so it needs a session: a guest session is enough. */
export function NeedsSession({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const { t } = useTranslation()
  if (isLoading) return null
  if (!isAuthenticated) return <EmptyState icon="📚" title={t('catalog.title')} subtitle={t('library.signInPrompt')} />
  return <>{children}</>
}
