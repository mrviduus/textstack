import { useState } from 'react'
import { stringToColor } from '../../utils/colors'

/** The cover of a book on a public profile, or the first letter of its title: also when the cover does not load. */
export function PublishedCover({ src, title }: { src: string | null | undefined; title: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  return src && src !== failed
    ? <img className="catalog-cover" src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
    : <div className="catalog-cover catalog-cover--empty" style={{ backgroundColor: stringToColor(title) }} aria-hidden="true">{title[0] ?? '?'}</div>
}
