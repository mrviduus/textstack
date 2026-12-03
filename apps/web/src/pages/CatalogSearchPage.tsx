import { useTranslation } from '../hooks/useTranslation'
import { SeoHead } from '../components/SeoHead'
import { CatalogSearch } from '../components/catalog/CatalogSearch'
import { NeedsSession } from '../components/catalog/NeedsSession'

/** Open Library search (#1752). */
export function CatalogSearchPage() {
  const { t } = useTranslation()
  return (
    <div className="catalog-page">
      <SeoHead title={t('catalog.title')} noindex />
      <h1 className="catalog-page__title">{t('catalog.title')}</h1>
      <NeedsSession><CatalogSearch /></NeedsSession>
    </div>
  )
}
