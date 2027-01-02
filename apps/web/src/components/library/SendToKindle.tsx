import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, capabilitiesFor, kindleApi } from '@textstack/shared'
import type { MenuBook } from './BookActionMenu'
import { Sheet } from '../Sheet'
import { useTranslation } from '../../hooks/useTranslation'

/** The error codes with their own message; any other error shows `failed`. */
const KNOWN = new Set([
  'kindle_address_invalid', 'kindle_address_missing', 'no_content', 'format_not_accepted', 'file_too_large', 'send_failed',
])

function errorKey(e: unknown): string {
  if (!(e instanceof ApiError)) return 'failed'
  if (e.status === 429) return 'rate_limited'
  const code = (e.body as { error?: unknown } | undefined)?.error
  return typeof code === 'string' && KNOWN.has(code) ? code : 'failed'
}

/**
 * What the app offers for this book: `send`; `format`, Kindle does not take this file; or `none`. An account sends the
 * current file (#2018). None when the format is not known (a book only on this device), and for a friend's book: it stays
 * in the app, and the server refuses to send it (#1763).
 */
export function kindleOffer(user: Parameters<typeof capabilitiesFor>[0], book: Pick<MenuBook, 'fileFormat' | 'sharedBy'>): 'send' | 'format' | 'none' {
  if (!capabilitiesFor(user).isAccount || !book.fileFormat || book.sharedBy) return 'none'
  return kindleApi.KINDLE_FORMATS.includes(book.fileFormat) ? 'send' : 'format'
}

/**
 * "Send to Kindle" (#2018): the reader's Kindle address and a Send button. Send saves the address when it changed,
 * then mails the book's current file. On success the sheet closes and `onSent` runs; on an error the sheet stays open.
 */
export function SendToKindle({ bookId, open, onClose, onSent }: {
  bookId: string
  open: boolean
  onClose: () => void
  onSent: () => void
}) {
  const { t } = useTranslation()
  const [address, setAddress] = useState('')
  const [saved, setSaved] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    // No address yet (or the read failed): the field stays empty, and the reader types one. The saved address fills
    // only an empty field: a reader who types before the read comes back keeps what they typed.
    kindleApi.getAddress().then((a) => { setSaved(a); setAddress((typed) => typed.trim() ? typed : a ?? '') }, () => {})
  }, [open])

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const typed = address.trim().toLowerCase()
    if (!typed) return
    setBusy(true)
    setError(null)
    try {
      if (typed !== saved) setSaved(await kindleApi.setAddress(typed))
      await kindleApi.send(bookId)
      onSent()
      onClose()
    } catch (err) {
      setError(errorKey(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose() }} title={t('library.kindle.send')}>
      <form className="profile-page__feedback" onSubmit={(e) => void send(e)}>
        <label className="profile-modal__hint" htmlFor="kindle-address">{t('library.kindle.address')}</label>
        <input
          id="kindle-address"
          type="email"
          className="profile-modal__input"
          autoComplete="off"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <p className="profile-modal__hint">{t('library.kindle.guide')}</p>
        <button type="submit" className="profile-modal__btn press-main" disabled={busy || !address.trim()}>{t('library.kindle.submit')}</button>
        {error && <p className="profile-modal__error" role="alert">{t(`library.kindle.errors.${error}`)}</p>}
      </form>
    </Sheet>
  )
}
