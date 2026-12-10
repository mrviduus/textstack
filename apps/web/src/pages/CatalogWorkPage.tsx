import { BackLink } from '../search/catalog/BackLink'
import { CatalogWorkCard } from '../search/catalog/CatalogWorkCard'
import { NeedsSession } from '../search/catalog/NeedsSession'

/** The book card of an Open Library work. */
export function CatalogWorkPage() {
  return (
    <div className="catalog-page">
      <BackLink />
      <NeedsSession><CatalogWorkCard /></NeedsSession>
    </div>
  )
}
