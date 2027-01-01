import { useEffect, useState } from 'react'
import { platform } from '../../platform'
import { ApiError, friendsApi, type BookReader } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { emitDataChange } from '../../lib/dataEvents'
import { DiscoverableSwitch } from '../../components/friends/DiscoverableSwitch'
import { ReaderAvatar } from '../../components/friends/ReaderAvatar'
import { ReaderSafety } from '../../components/friends/ReaderSafety'

/**
 * Case, spaces, dashes and quotes do not make another book (as the server's title key); a subtitle or a volume does.
 */
const looseTitle = (title: string) =>
  title.toLowerCase().replace(/[\u2013\u2014\u2010\u2011\u2012\u2015\u2212]/g, '-').replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/[\u201c\u201d\u201e]/g, '"').replace(/[ \t\n\r\f\v\u00a0]+/g, ' ').trim()

/**
 * "Who reads this book" (#1758, #1771): the readers who show themselves on book cards and have this book (the same
 * title key, #1875: case, dashes, quotes and the subtitle do not count; the author is not matched). Friends come first. "Add friend" sends a friend request; "Ask to
 * read" (#1801) asks a friend for the book, and the friend's accept shares it. With nobody in the list, the section
 * says so and shows the switch "Show me on book cards".
 */
export function BookReaders({ work }: {
  /** An Open Library work, or a readers' book that Open Library does not have (`workKey` null, #1876). */
  work: { workKey: string | null; title: string; author: string | null }
}) {
  const { t } = useTranslation()
  const [readers, setReaders] = useState<BookReader[] | null>(null)
  const [discoverable, setDiscoverable] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [refused, setRefused] = useState(false)

  useEffect(() => {
    let live = true
    // Friends first, once, when the list comes. The sort is stable: the API's order stays inside each group.
    friendsApi.listReaders(work.workKey, work.title, work.author).then(
      (r) => { if (live) setReaders([...r].sort((a, b) => Number(b.isFriend) - Number(a.isFriend))) },
      () => {},
    )
    return () => { live = false }
  }, [work.workKey, work.title, work.author])

  const empty = readers?.length === 0
  useEffect(() => {
    if (!empty) return
    // Only an empty list shows the switch, so only then ask for its state.
    let live = true
    friendsApi.getFriends().then((s) => { if (live) setDiscoverable(s.discoverable) }, () => {})
    return () => { live = false }
  }, [empty])

  // No answer yet, or no answer at all (offline): no section.
  if (readers === null) return null

  const update = (userId: string, change: Partial<BookReader>) =>
    setReaders((list) => list?.map((r) => (r.userId === userId ? { ...r, ...change } : r)) ?? null)

  const request = async (reader: BookReader) => {
    setBusy(reader.userId)
    setFailed(false)
    setRefused(false)
    try {
      // A friend: "Ask to read" the friend's book (#1801). Anyone else: a friend request that names the book.
      // The friend's own title (#1875): the soft match can join two volumes, and the ask names the one shown.
      const status = await friendsApi.sendRequest(reader.userId, work.workKey, reader.bookTitle ?? work.title, undefined, reader.isFriend)
      // The first friend action asks for pushes, so the answer can reach this phone (#1796).
      platform.push?.ask()
      // "accepted": the other reader had asked first, so they are friends now. Their request no longer waits.
      if (status === 'accepted') {
        update(reader.userId, { isFriend: true })
        emitDataChange('friends')
      } else {
        update(reader.userId, { requested: true })
      }
    } catch (e) {
      // 409 for a stranger: already friends (the other reader accepted in the meantime). For a friend's ask it is a
      // refusal (the friend's own request waits, or the copy is gone): say so.
      if (e instanceof ApiError && e.status === 409 && !reader.isFriend) {
        update(reader.userId, { isFriend: true })
        emitDataChange('friends')
      } else if (e instanceof ApiError && e.status === 409) {
        // A friend's ask refused: a request of the two waits, or the friend's copy is gone. A retry cannot help.
        update(reader.userId, { canAsk: false })
        setRefused(true)
      } else {
        setFailed(true)
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="catalog-readers" aria-labelledby="catalog-readers-title">
      <h2 id="catalog-readers-title" className="catalog-readers__title">{t('catalog.readers.title')}</h2>
      {empty ? (
        <>
          <p className="catalog-readers__empty">{t('catalog.readers.empty')}</p>
          {discoverable !== null && <DiscoverableSwitch value={discoverable} onChange={setDiscoverable} />}
        </>
      ) : (
        <ul className="catalog-readers__list">
          {readers.map((r) => (
            <li key={r.userId} className="catalog-readers__item">
              <ReaderAvatar name={r.name} avatarUrl={r.avatarUrl} />
              <span className="catalog-readers__name">
                {/* A friend with progress: one line, "Vasyl · friend · 42%". */}
                {r.isFriend && r.fraction !== null
                  ? t('catalog.readers.friendProgress', { name: r.name, percent: Math.round(r.fraction * 100) })
                  : r.name}
                {/* #1875: the titles match softly ("…: Volume 2"); the reader sees which book it is. */}
                {r.bookTitle && looseTitle(r.bookTitle) !== looseTitle(work.title) && (
                  <small className="catalog-readers__similar">{t('catalog.readers.similar', { title: r.bookTitle })}</small>
                )}
              </span>
              {r.isFriend && r.fraction === null && <span className="catalog-readers__state">{t('catalog.readers.friend')}</span>}
              {r.isFriend ? (
                r.requested ? (
                  <span className="catalog-readers__state">{t('catalog.readers.requested')}</span>
                ) : !r.canAsk ? null : (
                  <button type="button" className="catalog-readers__button" disabled={busy === r.userId} aria-label={t('catalog.readers.askToReadName', { name: r.name })} onClick={() => void request(r)}>
                    {t('catalog.readers.askToRead')}
                  </button>
                )
              ) : r.requested ? (
                <span className="catalog-readers__state">{t('catalog.readers.requested')}</span>
              ) : (
                <button type="button" className="catalog-readers__button" disabled={busy === r.userId} aria-label={t('catalog.readers.addFriendName', { name: r.name })} onClick={() => void request(r)}>
                  {t('catalog.readers.addFriend')}
                </button>
              )}
              <ReaderSafety userId={r.userId} name={r.name} onBlocked={() => setReaders((list) => list?.filter((x) => x.userId !== r.userId) ?? null)} />
            </li>
          ))}
        </ul>
      )}
      {readers.some((r) => !r.isFriend && !r.requested) && <p className="who-can-read__note">{t('catalog.readers.addFriendWhy')}</p>}
      {failed && <p className="catalog-page__status" role="alert">{t('catalog.readers.failed')}</p>}
      {refused && <p className="catalog-page__status" role="alert">{t('catalog.readers.askRefused')}</p>}
    </section>
  )
}
