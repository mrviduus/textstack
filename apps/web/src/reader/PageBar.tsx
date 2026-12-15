import { useState } from 'react'
import { useTranslation } from '../hooks/useTranslation'

/** The reader's page and the book's pages (the page's `relocate`: a PDF's pages, a reflowable book's equal parts). */
export interface Pages {
  page: number
  pages: number
}

/**
 * #1930: the wide bottom bar's pages. "41 / 270" is a button: a click turns it into a field with the page selected;
 * Enter goes to the page typed, Escape or a click away leaves it. The slider goes through the whole book: the page
 * number follows the thumb, and the book goes there when the thumb is let go (a key: at once).
 */
export function PageBar({ pages, onGo }: { pages: Pages; onGo: (page: number) => void }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  /** The slider's page while the thumb is held; null when let go. */
  const [dragged, setDragged] = useState<number | null>(null)
  const shown = dragged ?? pages.page
  const go = (n: number) => {
    if (Number.isInteger(n) && n >= 1 && n <= pages.pages) onGo(n)
  }
  // A screen holds a few pages: the slider let go where it was moves nothing.
  const release = () => {
    if (dragged !== null && dragged !== pages.page) go(dragged)
    setDragged(null)
  }
  return (
    <>
      {draft !== null ? (
        <input
          className="v2-reader__page-input"
          aria-label={t('v2Reader.goToPage')}
          inputMode="numeric"
          autoFocus
          value={draft}
          size={String(pages.pages).length + 1}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 7))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              go(Number(draft))
              setDraft(null)
            } else if (e.key === 'Escape') {
              // The field's own Escape: the bars stay as they are.
              e.stopPropagation()
              setDraft(null)
            }
          }}
          onBlur={() => setDraft(null)}
        />
      ) : (
        <button type="button" className="v2-reader__page-jump" data-testid="v2-page" title={t('v2Reader.goToPage')}
          aria-label={t('v2Reader.pageOf', { page: shown, pages: pages.pages })} onClick={() => setDraft(String(pages.page))}>
          {shown} / {pages.pages}
        </button>
      )}
      <input
        type="range"
        className="v2-reader__slider"
        data-testid="v2-slider"
        min={1}
        max={pages.pages}
        value={shown}
        aria-label={t('v2Reader.pageSlider')}
        aria-valuetext={t('v2Reader.pageOf', { page: shown, pages: pages.pages })}
        onChange={(e) => setDragged(Number(e.target.value))}
        onPointerUp={release}
        // A touch the browser takes over (a pan) ends with no pointerup: the place it reached still counts.
        onPointerCancel={release}
        onKeyUp={release}
        onBlur={() => setDragged(null)}
      />
    </>
  )
}
