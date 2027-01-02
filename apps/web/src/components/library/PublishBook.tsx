import { useEffect, useState } from 'react'
import { ApiError, friendsApi, profilesApi } from '@textstack/shared'
import { Sheet } from '../Sheet'
import { LocalizedLink } from '../LocalizedLink'
import { ReaderAvatar } from '../friends/ReaderAvatar'
import { PublishedCover } from '../profile/PublishedCover'
import { useAuth } from '../../context/AuthContext'
import { useCoverRetry } from '../../hooks/useCoverRetry'
import { useTranslation } from '../../hooks/useTranslation'
import { platform } from '../../platform'
import type { UserBook } from '../../api/userBooks'

/**
 * "Public profile" of a book (ADR-041): the reader sees exactly what anyone with the link will see, then publishes the
 * book. For a published book: the way to the profile, and "Take it back". The server says which books are public, so
 * the sheet is right on every device.
 */
export function PublishBook({ book, open, onClose }: {
  book: Pick<UserBook, 'id' | 'title' | 'author' | 'coverPath'>
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const userId = user?.id
  /** Null: not known yet. */
  const [published, setPublished] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  /** The key of the error line, or null. */
  const [failed, setFailed] = useState<'publicProfile.failed' | 'publicProfile.notOnServer' | null>(null)
  const [coverHidden, , coverSrc] = useCoverRetry(open ? platform.library.getUserBookCoverUrl(book.coverPath) : null)

  useEffect(() => {
    if (!open || !userId) return
    let live = true
    setPublished(null)
    setFailed(null)
    profilesApi.getProfile(userId).then(
      (p) => { if (live) setPublished(p.books.some((b) => b.bookId === book.id)) },
      (e) => {
        if (!live) return
        // 404: this reader has published nothing yet.
        if (e instanceof ApiError && e.status === 404) setPublished(false)
        else setFailed('publicProfile.failed')
      },
    )
    return () => { live = false }
  }, [open, userId, book.id])

  if (!user) return null

  const change = async (on: boolean) => {
    setBusy(true)
    setFailed(null)
    try {
      await (on ? profilesApi.publish(book.id) : profilesApi.unpublish(book.id))
      setPublished(on)
    } catch (e) {
      setFailed(on && e instanceof ApiError && e.status === 404 ? 'publicProfile.notOnServer' : 'publicProfile.failed')
    } finally {
      setBusy(false)
    }
  }

  const name = user.name || friendsApi.NO_NAME
  return (
    <Sheet open={open} onClose={onClose} title={t('publicProfile.title')}>
      {published !== null && (
        <>
          <p className="who-can-read__note">{t(published ? 'publicProfile.isPublic' : 'publicProfile.preview')}</p>
          <div className="public-profile__preview" role="group" aria-label={t('publicProfile.previewLabel')}>
            <div className="who-can-read__row public-profile__reader">
              <ReaderAvatar name={name} avatarUrl={user.picture} />
              <span className="who-can-read__name">{name}</span>
            </div>
            <div className="catalog-book">
              <PublishedCover src={coverHidden ? null : coverSrc} title={book.title} />
              <span className="catalog-book__text">
                <span className="catalog-book__title">{book.title}</span>
                {book.author && <span className="catalog-book__author">{book.author}</span>}
              </span>
            </div>
          </div>
          <p className="who-can-read__note">{t('publicProfile.never')}</p>
          <div className="public-profile__actions">
            {published ? (
              <>
                <LocalizedLink to={`/profiles/${user.id}`} className="profile-page__link">{t('publicProfile.open')}</LocalizedLink>
                <button type="button" className="catalog-readers__button" disabled={busy} onClick={() => void change(false)}>{t('publicProfile.takeBack')}</button>
              </>
            ) : (
              <button type="button" className="profile-modal__btn press-main" disabled={busy} onClick={() => void change(true)}>{t('publicProfile.publish')}</button>
            )}
          </div>
        </>
      )}
      {failed && <p className="profile-modal__error" role="alert">{t(failed)}</p>}
    </Sheet>
  )
}
