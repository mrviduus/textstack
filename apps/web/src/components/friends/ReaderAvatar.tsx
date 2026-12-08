import { useState } from 'react'
import { getStorageUrl } from '@textstack/shared'

/** A reader's photo, or the first letter of the name: also when the photo does not load (#1857). */
export function ReaderAvatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const src = getStorageUrl(avatarUrl)
  const [failed, setFailed] = useState<string | null>(null)
  return src && src !== failed
    ? <img className="reader-avatar" src={src} alt="" onError={() => setFailed(src)} />
    : <span className="reader-avatar reader-avatar--empty" aria-hidden="true">{name.trim()[0]?.toUpperCase() ?? '?'}</span>
}
