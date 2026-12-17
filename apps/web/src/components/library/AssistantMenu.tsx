import { useEffect, useRef, useState, type ReactNode } from 'react'
import { buildChapterDiscussBrief, buildHandoffBrief, buildNotesDiscussBrief, type Assistant, type HandoffBook } from '@textstack/shared'
import { useAssistantLauncher } from '../../hooks/useAssistantLauncher'
import { useTranslation } from '../../hooks/useTranslation'
import { ConnectAssistantDialog } from './ReviewChapterButton'

/**
 * "✦ Assistant ▾" next to Continue Reading — the one way from a book page into the reader's own
 * Claude or ChatGPT. ONE discuss item: the chapter the reader is on when there is one, else the
 * whole book. Never both.
 * Both go through `useAssistantLauncher`, the same path as the chapter-row Discuss.
 */
interface Props {
  /** The book and where the reader is — `buildHandoffBrief` input. Upload: bookId; catalog: editionId + slug. */
  book: HandoffBook
  /** From `currentReviewChapter`; null → discuss the whole book instead. */
  current: { slug: string; title: string; reviewed: boolean } | null
  /** #1885: an icon button in the reader's bar, with this accessible name, and the menu opening to the left. */
  iconLabel?: string
  /** #1938: the bar button's icon (the connected assistant's logo); else the ✦ of the book page's button. */
  icon?: ReactNode
  /** The menu opened or closed (the reader keeps its bars shown while it is open). */
  onOpenChange?: (open: boolean) => void
}

export function AssistantMenu({ book, current, iconLabel, icon, onOpenChange }: Props) {
  const { t } = useTranslation()
  const launcher = useAssistantLauncher({ eager: false })
  const [open, setOpenState] = useState(false)
  const setOpen = (next: boolean) => { setOpenState(next); onOpenChange?.(next) }
  const root = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    // A tap in the reader's book frame never reaches this document: the window loses focus instead.
    const onBlur = () => close()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('blur', onBlur)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('blur', onBlur) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const close = () => { setOpen(false); launcher.cancelPick() }

  const toggle = () => {
    if (open) return close()
    setOpen(true)
    // Opening the menu is the gesture before the item click: by then the grants are known and the
    // click can open the chat synchronously.
    void launcher.prefetch()
  }

  const run = async (brief: () => string) => {
    // 'pick' keeps the menu open on the Claude / ChatGPT choice.
    if ((await launcher.launch(brief)) !== 'pick') setOpen(false)
  }

  const discuss = () => buildHandoffBrief(book)
  const discussChapter = (slug: string, title: string) => () => buildChapterDiscussBrief({
    title: book.title, author: book.author, bookId: book.bookId, editionId: book.editionId, slug: book.slug,
    chapterSlug: slug, chapterTitle: title,
  })

  const chat = (a: Assistant) => t(a === 'claude' ? 'library.assistant.claude' : 'library.assistant.chatgpt')

  return (
    <span className="assistant-menu" ref={root}>
      {iconLabel ? (
        <button type="button" className="reader-top-bar__btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label={iconLabel} title={iconLabel}>
          {icon ?? (
            // The ✦ of the book page's button, drawn inline as the other bar icons: the icon font does not load offline.
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" />
            </svg>
          )}
        </button>
      ) : (
        <button
          type="button"
          className="assistant-menu__btn"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <span aria-hidden="true">✦ </span>{t('library.assistant.button')}<span aria-hidden="true"> ▾</span>
        </button>
      )}
      {open && (
        <div className={`assistant-menu__list${iconLabel ? ' assistant-menu__list--end' : ''}`} role="menu" aria-label={t('library.assistant.button')}>
          {launcher.pending ? (
            <>
              <span className="assistant-menu__title">{t('library.assistant.pickTitle')}</span>
              {(['claude', 'chatgpt'] as const).map(a => (
                <button key={a} type="button" role="menuitem" className="assistant-menu__item"
                  onClick={() => { launcher.pick(a); setOpen(false) }}>
                  {chat(a)}
                </button>
              ))}
            </>
          ) : (
            <>
              {current ? (
                <button type="button" role="menuitem" className="assistant-menu__item"
                  onClick={() => void run(discussChapter(current.slug, current.title))}>
                  {t('library.assistant.reviewCurrent')}
                  <span className="assistant-menu__sub">{current.title}</span>
                </button>
              ) : (
                <button type="button" role="menuitem" className="assistant-menu__item" onClick={() => void run(discuss)}>
                  {t('library.assistant.discuss')}
                </button>
              )}
              {/* #1961: the reader's own records of an upload (its id line names them), never its text. */}
              {book.bookId && (
                <button type="button" role="menuitem" className="assistant-menu__item" onClick={() => void run(() => buildNotesDiscussBrief(book))}>
                  {t('library.assistant.discussNotes')}
                </button>
              )}
              {launcher.canSwitch && (
                <div className="assistant-menu__chat" role="group" aria-label={t('library.assistant.chatIn')}>
                  <span>{t('library.assistant.chatIn')}</span>
                  {(['claude', 'chatgpt'] as const).map(a => (
                    <button key={a} type="button" aria-pressed={launcher.remembered === a} onClick={() => launcher.remember(a)}>
                      {chat(a)}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {launcher.connect && <ConnectAssistantDialog onClose={launcher.closeConnect} />}
    </span>
  )
}
