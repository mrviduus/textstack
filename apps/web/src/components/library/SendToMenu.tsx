import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useTranslation } from '../../hooks/useTranslation'
import { siteUrl } from '../../lib/siteUrl'
import { titlePath } from '../../search/works'
import { AssistantPanel } from './AssistantPanel'
import type { MenuBook } from './BookActionMenu'
import { kindleOffer, SendToKindle } from './SendToKindle'

/**
 * "Send to ▾" next to Read and Assistant on the book page: every way out of TextStack for this book. A menu on a wide
 * screen, a bottom sheet on a phone (`AssistantPanel`).
 *
 * The link is the book's card: the title and the author. It opens no file, no notes and no library, so a guest and the
 * reader of a friend's book can share it too. Only the file has a rule, and it is the one of Send to Kindle.
 */
export function SendToMenu({ book }: { book: Pick<MenuBook, 'id' | 'title' | 'author' | 'fileFormat' | 'sharedBy'> }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { language } = useLanguage()
  const [open, setOpen] = useState(false)
  const [kindle, setKindle] = useState(false)
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null)
  const offer = kindleOffer(user, book)
  const url = siteUrl(`/${language}${titlePath(book.title, book.author ?? null)}`)
  const close = () => setOpen(false)

  useEffect(() => {
    if (!said) return
    const id = window.setTimeout(() => setSaid(null), said.ok ? 2500 : 4000)
    return () => window.clearTimeout(id)
  }, [said])

  const copy = async () => {
    close()
    try {
      await navigator.clipboard.writeText(url)
      setSaid({ text: t('library.sendTo.copied'), ok: true })
    } catch {
      setSaid({ text: t('library.sendTo.copyFailed'), ok: false })
    }
  }
  const share = async () => {
    close()
    try {
      await navigator.share({ title: book.title, url })
    } catch (e) {
      // The reader closed the system's sheet: nothing to say.
      if (!(e instanceof DOMException && e.name === 'AbortError')) setSaid({ text: t('library.sendTo.shareFailed'), ok: false })
    }
  }

  const label = t('library.sendTo.button')
  const row = 'assistant-btn assistant-btn--row'
  return (
    <span className="send-to">
      <AssistantPanel open={open} onClose={close} role="menu" label={label} button={(
        <button type="button" className="assistant-menu__btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
          {label}<span aria-hidden="true"> ▾</span>
        </button>
      )}>
        {offer !== 'none' && (
          <button type="button" role="menuitem" className={row} aria-disabled={offer === 'format' || undefined}
            onClick={() => { if (offer === 'format') return; close(); setKindle(true) }}>
            <span className="assistant-menu__item">
              {t('library.sendTo.kindle')}
              {offer === 'format' && <span className="assistant-menu__sub">{t('library.kindle.formatOnly')}</span>}
            </span>
          </button>
        )}
        <a role="menuitem" className={row} target="_blank" rel="noopener noreferrer" onClick={close}
          href={`https://t.me/share/url?${new URLSearchParams({ url, text: book.title })}`}>
          {t('library.sendTo.telegram')}
        </a>
        {/* Not in every browser, and not in the WebView of the Android app: Copy link is there for them. */}
        {typeof navigator.share === 'function' && (
          <button type="button" role="menuitem" className={row} onClick={() => void share()}>{t('library.sendTo.share')}</button>
        )}
        <button type="button" role="menuitem" className={row} onClick={() => void copy()}>{t('library.sendTo.copy')}</button>
      </AssistantPanel>
      {said && (
        <span className={`book-card-menu__toast book-card-menu__toast--${said.ok ? 'success' : 'error'}`} role="status">{said.text}</span>
      )}
      {offer === 'send' && (
        <SendToKindle bookId={book.id} open={kindle} onClose={() => setKindle(false)} onSent={() => setSaid({ text: t('library.kindle.sent'), ok: true })} />
      )}
    </span>
  )
}
