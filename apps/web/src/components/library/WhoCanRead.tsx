import { useEffect, useState } from 'react'
import { ApiError, grantsApi, syncApi, type BookGrant } from '@textstack/shared'
import { Sheet } from '../Sheet'
import { ReaderAvatar } from '../friends/ReaderAvatar'
import { useTranslation } from '../../hooks/useTranslation'

/**
 * "Who can read" (#1763): the owner's friends, each with a checkbox. A check lets the friend read this book, and an
 * uncheck takes it back, at once. At most 5 friends per book: at the limit the other boxes are off.
 */
export function WhoCanRead({ bookId, open, onClose }: { bookId: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const [friends, setFriends] = useState<BookGrant[] | null>(null)
  const [busy, setBusy] = useState(false)
  /** The error line: a key of `library.grants`, or null. */
  const [failed, setFailed] = useState<'failed' | 'noContent' | null>(null)

  useEffect(() => {
    if (!open) return
    setFriends(null)
    setFailed(null)
    grantsApi.listGrants(bookId).then(setFriends, () => setFailed('failed'))
  }, [open, bookId])

  const readers = friends?.filter((f) => f.canRead).length ?? 0
  const atLimit = readers >= grantsApi.GRANT_LIMIT

  const toggle = async (friend: BookGrant) => {
    setBusy(true)
    setFailed(null)
    try {
      if (friend.canRead) await grantsApi.revoke(bookId, friend.userId)
      else await grantsApi.grant(bookId, friend.userId)
      setFriends((all) => all?.map((f) => (f.userId === friend.userId ? { ...f, canRead: !f.canRead } : f)) ?? null)
    } catch (e) {
      // 409 `grant_limit`: another device took the last place. The list again shows the limit.
      if (e instanceof ApiError && e.status === 409) setFriends(await grantsApi.listGrants(bookId).catch(() => friends))
      // 404 `no_content`: the server has no bytes of this book, so a friend has nothing to read.
      else setFailed(syncApi.syncErrorOf(e)?.code === 'no_content' ? 'noContent' : 'failed')
    } finally {
      setBusy(false)
    }
  }

  // No friends yet: close the sheet and put the reader in the library's search field, the way to a book card.
  // After the next frame: the sheet gives the focus back to its opener when it closes.
  const findFriends = () => {
    onClose()
    setTimeout(() => document.querySelector<HTMLInputElement>('.library-search__input')?.focus(), 0)
  }

  return (
    <Sheet open={open} onClose={onClose} title={t('library.grants.whoCanRead')} className="who-can-read">
      {friends && friends.length === 0 && (
        <p className="who-can-read__note">
          <button type="button" className="who-can-read__find" onClick={findFriends}>{t('library.grants.noFriends')}</button>
        </p>
      )}
      {friends && friends.length > 0 && <p className="who-can-read__note">{t('library.grants.why')}</p>}
      {friends && friends.length > 0 && (
        <ul className="who-can-read__list">
          {friends.map((f) => (
            <li key={f.userId}>
              <label className="who-can-read__row">
                <ReaderAvatar name={f.name} avatarUrl={f.avatarUrl} />
                <span className="who-can-read__name">{f.name}</span>
                <input
                  type="checkbox"
                  checked={f.canRead}
                  disabled={busy || (atLimit && !f.canRead)}
                  onChange={() => void toggle(f)}
                />
              </label>
            </li>
          ))}
        </ul>
      )}
      {atLimit && <p className="who-can-read__note">{t('library.grants.limit')}</p>}
      {failed && <p className="profile-modal__error" role="alert">{failed === 'noContent' ? t('library.grants.noContent') : t('library.grants.failed')}</p>}
    </Sheet>
  )
}
