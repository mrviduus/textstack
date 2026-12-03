import { getStorageUrl } from '@textstack/shared'

/** A reader's photo, or the first letter of the name. */
export function ReaderAvatar({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const src = getStorageUrl(avatarUrl)
  return src
    ? <img className="reader-avatar" src={src} alt="" />
    : <span className="reader-avatar reader-avatar--empty" aria-hidden="true">{name.trim()[0]?.toUpperCase() ?? '?'}</span>
}
