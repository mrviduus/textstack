import { useEffect, useState, type ReactNode } from 'react'
import { bookLinkApi, capabilitiesFor } from '@textstack/shared'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useTranslation } from '../../hooks/useTranslation'
import { siteUrl } from '../../lib/siteUrl'
import { titlePath } from '../../search/works'
import { AssistantPanel } from './AssistantPanel'
import type { MenuBook } from './BookActionMenu'
import { kindleOffer, SendToKindle } from './SendToKindle'

type SharedBook = Pick<MenuBook, 'id' | 'title' | 'author' | 'fileFormat' | 'sharedBy'>
type Say = (text: string, ok: boolean) => void

const ROW = 'assistant-btn assistant-btn--row'

const SHARE = <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></>

function Icon({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

/**
 * The rows that send the link of a book: the system's share, and Copy link. Mount them when the panel opens: the link
 * comes then, not on the tap, because a browser refuses to share after a wait.
 *
 * The link of the reader's own book is a book link (ADR-042): who opens it can read and download the book. A guest, the
 * reader of a friend's book, and a book with no file on the server have the link of the book's card: title and author.
 */
export function ShareItems({ book, close, say }: { book: SharedBook; close: () => void; say: Say }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { language } = useLanguage()
  const opensBook = capabilitiesFor(user).isAccount && !!book.fileFormat && !book.sharedBy
  const [link, setLink] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const url = opensBook ? link : siteUrl(`/${language}${titlePath(book.title, book.author ?? null)}`)

  useEffect(() => {
    if (!opensBook) return
    let live = true
    bookLinkApi.getBookLink(book.id).then(
      (path) => { if (live) setLink(siteUrl(path)) },
      () => { if (live) setFailed(true) },
    )
    return () => { live = false }
  }, [opensBook, book.id])

  const copy = async () => {
    if (!url) return
    close()
    try {
      await navigator.clipboard.writeText(url)
      say(t('library.sendTo.copied'), true)
    } catch {
      say(t('library.sendTo.copyFailed'), false)
    }
  }
  const share = async () => {
    if (!url) return
    close()
    try {
      await navigator.share({ title: book.title, url })
    } catch (e) {
      // The reader closed the system's sheet: nothing to say.
      if (!(e instanceof DOMException && e.name === 'AbortError')) say(t('library.sendTo.shareFailed'), false)
    }
  }

  const off = !url || undefined
  return (
    <>
      {typeof navigator.share === 'function' ? (
        <button type="button" role="menuitem" className={ROW} aria-disabled={off} onClick={() => void share()}>
          <Icon>{SHARE}</Icon>
          {t('library.sendTo.share')}
        </button>
      ) : (
        // No system share here (some browsers on a computer): Telegram has a row.
        <a role="menuitem" className={ROW} target="_blank" rel="noopener noreferrer" onClick={() => { if (url) close() }} aria-disabled={off}
          href={url ? `https://t.me/share/url?${new URLSearchParams({ url, text: book.title })}` : undefined}>
          <Icon><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" /></Icon>
          {t('library.sendTo.telegram')}
        </a>
      )}
      <button type="button" role="menuitem" className={ROW} aria-disabled={off} onClick={() => void copy()}>
        <Icon><path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7" /></Icon>
        <span className="assistant-menu__item">
          {t('library.sendTo.copy')}
          {failed && <span className="assistant-menu__sub">{t('library.sendTo.linkFailed')}</span>}
        </span>
      </button>
    </>
  )
}

/**
 * "Share ▾" next to Read and Assistant on the book page: every way out of TextStack for this book. A menu on a wide
 * screen, a bottom sheet on a phone (`AssistantPanel`). In the library, `BookActionMenu` shows the same link rows.
 */
export function ShareMenu({ book }: { book: SharedBook }) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [kindle, setKindle] = useState(false)
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null)
  const offer = kindleOffer(user, book)
  const close = () => setOpen(false)

  useEffect(() => {
    if (!said) return
    const id = window.setTimeout(() => setSaid(null), said.ok ? 2500 : 4000)
    return () => window.clearTimeout(id)
  }, [said])

  const label = t('library.sendTo.button')
  return (
    <span className="send-to">
      <AssistantPanel open={open} onClose={close} role="menu" label={label} button={(
        <button type="button" className="assistant-menu__btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
          <Icon size={16}>{SHARE}</Icon> {label}<span aria-hidden="true"> ▾</span>
        </button>
      )}>
        <ShareItems book={book} close={close} say={(text, ok) => setSaid({ text, ok })} />
        {offer !== 'none' && (
          <button type="button" role="menuitem" className={ROW} aria-disabled={offer === 'format' || undefined}
            onClick={() => { if (offer === 'format') return; close(); setKindle(true) }}>
            <Icon><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M9 7h6M9 11h6M12 18h.01" /></Icon>
            <span className="assistant-menu__item">
              {t('library.kindle.send')}
              {offer === 'format' && <span className="assistant-menu__sub">{t('library.kindle.formatOnly')}</span>}
            </span>
          </button>
        )}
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
