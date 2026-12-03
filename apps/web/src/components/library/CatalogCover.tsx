import { useState } from 'react'
import { catalogApi } from '@textstack/shared'
import { stringToColor } from '../../utils/colors'

/** A book cover from Open Library, or the first letter of the title when it has none. */
export function CatalogCover({ title, coverId, size = 'M' }: { title: string; coverId: number | null; size?: 'M' | 'L' }) {
  const [failed, setFailed] = useState(false)
  return coverId && !failed
    ? <img className="catalog-cover" src={catalogApi.coverUrl(coverId, size)} alt="" loading="lazy" onError={() => setFailed(true)} />
    : <div className="catalog-cover catalog-cover--empty" style={{ backgroundColor: stringToColor(title) }} aria-hidden="true">{title[0] ?? '?'}</div>
}
