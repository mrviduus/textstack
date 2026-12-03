import type { WishlistItem } from '@textstack/shared'
import { LocalizedLink } from '../LocalizedLink'
import { CatalogCover } from './CatalogCover'

/** The "Want to read" tab of the library (#1752): books found in Open Library, not in the library yet. */
export function WantToReadList({ items, onRemove, t }: {
  items: WishlistItem[]
  onRemove: (item: WishlistItem) => void
  t: (key: string, vars?: Record<string, string | number>) => string
}) {
  return (
    <div role="tabpanel" aria-label={t('library.status.wantToRead')} className="want-to-read">
      {items.length === 0 ? (
        <div className="library-filters__empty">
          <p>{t('catalog.wantEmpty')}</p>
          <LocalizedLink to="/catalog">{t('catalog.findBook')}</LocalizedLink>
        </div>
      ) : (
        <ul className="catalog-results">
          {items.map((item) => (
            <li key={item.id} className="want-to-read__item">
              <LocalizedLink to={`/catalog/works/${item.workKey}`} className="catalog-book">
                <CatalogCover title={item.title} coverId={item.coverId} />
                <span className="catalog-book__text">
                  <span className="catalog-book__title">{item.title}</span>
                  {item.author && <span className="catalog-book__author"> {item.author}</span>}
                </span>
              </LocalizedLink>
              <button
                type="button"
                className="want-to-read__remove"
                aria-label={t('catalog.remove', { title: item.title })}
                onClick={() => onRemove(item)}
              >
                <span className="material-icons-outlined" aria-hidden="true">close</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
