import { BackLink } from '../components/catalog/BackLink'
import { CatalogWorkCard } from '../components/catalog/CatalogWorkCard'
import { NeedsSession } from '../components/catalog/NeedsSession'

/** The book card of an Open Library work. */
export function CatalogWorkPage() {
  return (
    <div className="catalog-page">
      <BackLink />
      <NeedsSession><CatalogWorkCard /></NeedsSession>
    </div>
  )
}
