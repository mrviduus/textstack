import type { ReactNode } from 'react'
import { LocalizedLink } from '../../components/LocalizedLink'
import { workPath } from '../works'
import { CatalogCover } from './CatalogCover'

/** A book row's link to its book card: the cover, the title and the author, then the row's own lines. */
export function CatalogBookLink({ book, children }: {
  book: { workKey: string; title: string; author: string | null; coverId: number | null }
  children?: ReactNode
}) {
  return (
    <LocalizedLink to={workPath(book.workKey)} className="catalog-book">
      <CatalogCover title={book.title} coverId={book.coverId} />
      <span className="catalog-book__text">
        <span className="catalog-book__title">{book.title}</span>
        {book.author && <span className="catalog-book__author"> {book.author}</span>}
        {children}
      </span>
    </LocalizedLink>
  )
}
