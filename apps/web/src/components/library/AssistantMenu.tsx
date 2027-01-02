import { useState, type ReactNode } from 'react'
import { buildChapterDiscussBrief, buildHandoffBrief, buildNotesDiscussBrief, chooseChat, type Assistant, type HandoffBook } from '@textstack/shared'
import { useAssistantLauncher } from '../../hooks/useAssistantLauncher'
import { useTranslation } from '../../hooks/useTranslation'
import { AssistantLogo } from '../../reader/assistant/AssistantLogo'
import { AssistantPanel, AssistantPick } from './AssistantPanel'
import { ConnectAssistantDialog } from './ConnectAssistantDialog'

/**
 * "✦ Assistant ▾" next to Continue Reading — the one way from a book page into the reader's own
 * Claude or ChatGPT. ONE discuss item: the chapter the reader is on when there is one, else the
 * whole book. Never both.
 * Both go through `useAssistantLauncher`, the same path as the feedback dialog.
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
  /** The class of the icon button (the reader's bar has its own). */
  className?: string
  /** The menu opened or closed (the reader keeps its bars shown while it is open). */
  onOpenChange?: (open: boolean) => void
}

export function AssistantMenu({ book, current, iconLabel, icon, className = 'reader-top-bar__btn', onOpenChange }: Props) {
  const { t } = useTranslation()
  const launcher = useAssistantLauncher({ eager: false })
  const [open, setOpenState] = useState(false)
  const setOpen = (next: boolean) => { setOpenState(next); onOpenChange?.(next) }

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

  // Which chat an item opens, once the grants are known (the launcher's own rule).
  const choice = launcher.grants && chooseChat(launcher.grants, launcher.remembered, { requireConnection: false })
  const chat = (a: Assistant) => t(a === 'claude' ? 'library.assistant.claude' : 'library.assistant.chatgpt')

  const label = iconLabel ?? t('library.assistant.button')
  const button = iconLabel ? (
    <button type="button" className={className} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label={iconLabel} title={iconLabel}>
      {icon ?? (
        // The ✦ of the book page's button, drawn inline as the other bar icons: the icon font does not load offline.
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" />
        </svg>
      )}
    </button>
  ) : (
    <button type="button" className="assistant-menu__btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
      <span aria-hidden="true">✦ </span>{label}<span aria-hidden="true"> ▾</span>
    </button>
  )

  return (
    <>
      <AssistantPanel open={open} onClose={close} button={button} role="menu" label={label} reader={!!iconLabel}>
        {launcher.pending ? (
          <AssistantPick onPick={(a) => { launcher.pick(a); setOpen(false) }} />
        ) : (
          <>
            {current ? (
              <button type="button" role="menuitem" className="assistant-btn assistant-btn--primary assistant-btn--row"
                onClick={() => void run(discussChapter(current.slug, current.title))}>
                <span className="assistant-menu__item">
                  {t('library.assistant.reviewCurrent')}
                  <span className="assistant-menu__sub">{current.title}</span>
                </span>
              </button>
            ) : (
              <button type="button" role="menuitem" className="assistant-btn assistant-btn--primary assistant-btn--row" onClick={() => void run(discuss)}>
                {t('library.assistant.discuss')}
              </button>
            )}
            {/* #1961: the reader's own records of an upload (its id line names them), never its text. */}
            {book.bookId && (
              <button type="button" role="menuitem" className="assistant-btn assistant-btn--row" onClick={() => void run(() => buildNotesDiscussBrief(book))}>
                {t('library.assistant.discussNotes')}
              </button>
            )}
            {/* Always there, so the items keep their place when the answer comes. */}
            <span className="assistant-menu__title">
              {!launcher.canSwitch && choice?.kind === 'open' && t('library.assistant.opensIn', { assistant: chat(choice.assistant) })}
            </span>
            {launcher.canSwitch && (
              <div className="assistant-menu__chat" role="group" aria-label={t('library.assistant.chatIn')}>
                <span className="assistant-menu__title">{t('library.assistant.chatIn')}</span>
                {(['claude', 'chatgpt'] as const).map(a => (
                  <button key={a} type="button" className="assistant-btn" aria-pressed={launcher.remembered === a} onClick={() => launcher.remember(a)}>
                    <AssistantLogo assistant={a} size={16} />
                    {chat(a)}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </AssistantPanel>
      {launcher.connect && <ConnectAssistantDialog onClose={launcher.closeConnect} />}
    </>
  )
}
