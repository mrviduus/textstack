import { BackLink } from '../search/catalog/BackLink'
import { NeedsSession } from '../search/catalog/NeedsSession'
import { TitleCard } from '../search/catalog/TitleCard'

/** The card of a readers' book that Open Library does not have (#1876). */
export function CatalogTitlePage() {
  return (
    <div className="catalog-page">
      <BackLink />
      <NeedsSession><TitleCard /></NeedsSession>
    </div>
  )
}
