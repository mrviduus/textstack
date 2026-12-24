import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { LANGUAGES, POPULAR_LANGUAGES, OTHER_LANGUAGES, getLanguage, type LanguageEntry } from '@textstack/shared'
import type { HighlightColor } from '../../../../../packages/reader/src/highlights.mjs'
import { SpeakStateIcon } from '../../components/vocabulary/SpeakButton'
import { getFlagUrl } from '../../data/flags'
import { useTranslation } from '../../hooks/useTranslation'

export const HIGHLIGHT_COLORS: { color: HighlightColor; labelKey: string; hex: string }[] = [
  { color: 'yellow', labelKey: 'reader.selectionToolbar.highlightYellow', hex: '#fef08a' },
  { color: 'green', labelKey: 'reader.selectionToolbar.highlightGreen', hex: '#bbf7d0' },
  { color: 'pink', labelKey: 'reader.selectionToolbar.highlightPink', hex: '#fbcfe8' },
  { color: 'blue', labelKey: 'reader.selectionToolbar.highlightBlue', hex: '#bfdbfe' },
]

type SpeakState = 'idle' | 'loading' | 'playing'
const SPEAK_LABEL = { idle: 'reader.selectionToolbar.listen', loading: 'reader.selectionToolbar.listenLoading', playing: 'reader.selectionToolbar.listenStop' } as const

/** The text the card is about: a tapped word or a selection. */
export interface TextCard {
  /** A tapped word: its card closes by itself (#2041). A selection's card stays: closing it would end the selection. */
  tapped: boolean
  /** Null: nothing to translate into (the book is in the reader's language). */
  translation: { text: string | null; loading: boolean; failed: boolean } | null
  explain: { text: string | null; loading: boolean; error: string | null } | null
  onExplain?: () => void
  /** #2107: translation is off and not asked for: the Translate button. `pick`: the reader chooses a language first. */
  translate?: { pick: boolean; run: () => void }
  /** Absent: no swatches (a tapped word has no selection to paint, an image or PDF book). */
  onHighlight?: (color: HighlightColor) => void
  onCopy: () => void
  onSpeak?: () => void
  speakState?: SpeakState
  /** Absent: no Save (no server book, a text over the vocabulary's limit). */
  save?: { saved: boolean; busy: boolean; saving?: boolean; onSave: () => void; onRemove?: () => void }
  /** Over the engine's limit: Translate, Explain and Listen are off, a notice says why. */
  tooLong?: boolean
  /** `confirmed`: nothing to choose before a save (the language is chosen, or translation is off). */
  language: { native: string; book: string; confirmed: boolean; onChange: (code: string) => void }
}

/** A drawn highlight: its colour, its note, Delete. */
export interface HighlightCard {
  color: HighlightColor
  note: string | null
  onRecolor: (color: HighlightColor) => void
  /** Every keystroke, Save and Cancel: the host writes a changed note whatever closes the card. Null: Delete. */
  onDraft: (draft: { text: string; from: string | null } | null) => void
  onDelete: () => void
}

interface Props {
  text: string
  /** Distance from the bottom of the screen: the bottom bar's height when it shows. */
  above: number
  /** A wide screen with a mouse: the card opens next to this rect (the word, in this document's coordinates). None: at the bottom. */
  anchor?: Rect | null
  onClose: () => void
  card: { kind: 'text'; text: TextCard } | { kind: 'highlight'; highlight: HighlightCard }
}

type Rect = { x: number; y: number; w: number; h: number }
type Side = 'below' | 'above' | 'over'
const GAP = 8
const MARGIN = 8
/** Less room than this on both sides (a selection of most of the page): the card goes over the text, at the bottom. */
const MIN_ROOM = 160

/**
 * Where a card of `size` goes next to `anchor` in a `view`: below the word when it fits, else above, else on the side
 * with more room, its height capped to that room (the card scrolls). With too little room on both sides it goes over
 * the text at the bottom of the view. `side`: keep the side chosen before, so a card that grows (Explain streams) never
 * jumps over the word; it scrolls instead.
 */
export function placeCard(anchor: Rect, size: { w: number; h: number }, view: { w: number; h: number }, side?: Side) {
  // A rect that runs past the view (a long highlight) counts only its visible part.
  const top = Math.max(0, anchor.y)
  const bottom = Math.min(view.h, anchor.y + anchor.h)
  const below = view.h - bottom - GAP - MARGIN
  const above = top - GAP - MARGIN
  const chosen: Side = side ?? (size.h <= below ? 'below'
    : size.h <= above ? 'above'
    : Math.max(below, above) < MIN_ROOM ? 'over'
    : below >= above ? 'below' : 'above')
  const left = Math.max(MARGIN, Math.min(anchor.x + anchor.w / 2 - size.w / 2, view.w - size.w - MARGIN))
  if (chosen === 'over') {
    const maxHeight = Math.round(view.h / 2)
    return { top: view.h - MARGIN - Math.min(size.h, maxHeight), left, maxHeight, side: chosen }
  }
  const room = chosen === 'below' ? below : above
  const h = Math.min(size.h, room)
  return { top: chosen === 'below' ? bottom + GAP : top - GAP - h, left, maxHeight: room, side: chosen }
}

const CLOSE_MS_MIN = 3000
const CLOSE_MS_MAX = 8000
const CLOSE_MS_PER_WORD = 350

/**
 * #2041: when the card of a tapped word closes by itself: time to read what it shows. Null: it stays. A selection's card
 * stays (the reader picks a colour), and so does a card that still loads, explains, speaks, or asks for a language.
 */
export function closeAfter(card: TextCard): number | null {
  const { translation, explain, language } = card
  if (!card.tapped || !language.confirmed) return null
  if (translation?.loading || explain?.loading || explain?.text || explain?.error) return null
  if (card.save?.busy || (card.speakState ?? 'idle') !== 'idle') return null
  const words = (translation?.text ?? '').split(/\s+/).filter(Boolean).length
  return Math.min(CLOSE_MS_MAX, Math.max(CLOSE_MS_MIN, words * CLOSE_MS_PER_WORD))
}

/** The anchored card's place: measured before paint, again whenever its content changes size. */
function usePlace(anchor: Rect | null | undefined, bottomBar: number, card: React.RefObject<HTMLDivElement | null>, body: React.RefObject<HTMLDivElement | null>) {
  const [place, setPlace] = useState<ReturnType<typeof placeCard> | null>(null)
  useLayoutEffect(() => {
    const el = card.current
    const inner = body.current
    if (!anchor || !el || !inner) return setPlace(null)
    let side: Side | undefined
    const measure = () => {
      const cs = getComputedStyle(el)
      const frame = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)
      const next = placeCard(anchor, { w: el.offsetWidth, h: inner.offsetHeight + frame }, { w: innerWidth, h: innerHeight - bottomBar }, side)
      side = next.side
      setPlace(next)
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(inner)
    return () => observer?.disconnect()
  }, [anchor, bottomBar])
  return place
}

/**
 * One card for the reading screen for a tapped word, a selection and a tapped highlight: the translation
 * at once, Explain inside it, and every action in one row. At the bottom of the screen, or next to the word on a wide
 * screen with a mouse (`anchor`). Non-modal: the book stays readable and a new tap replaces what the card shows.
 * Closes on ×, Escape and a tap in the book (the host's `popupStep`), and by itself for a tapped word the reader does not
 * use the card of (`closeAfter`).
 */
export function ReaderCard({ text, above, anchor, onClose, card }: Props) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const place = usePlace(anchor, above, root, body)
  const [picker, setPicker] = useState(false)
  const pickerRef = useRef(picker)
  pickerRef.current = picker

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // The card owns Escape: the host's own keydown (on window) must not close the card a second time.
      e.stopPropagation()
      if (pickerRef.current) setPicker(false)
      else onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // #2041: used once (a touch, the mouse over it, the focus in it), it is the reader's to close, until the next word.
  const [usedFor, setUsedFor] = useState<string | null>(null)
  const use = () => setUsedFor(text)
  const wait = card.kind === 'text' && usedFor !== text ? closeAfter(card.text) : null
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (wait === null) return
    const timer = setTimeout(() => close.current(), wait)
    return () => clearTimeout(timer)
  }, [text, wait])

  // A mouse down on a button would move the focus out of the book and end its selection. The card's text stays
  // selectable (the reader copies a translation or an explanation from it).
  const keepSelection = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) e.preventDefault()
  }

  return (
    <div
      ref={root}
      className={anchor ? 'reader-card reader-card--anchored' : 'reader-card'}
      role="dialog"
      aria-label={text}
      style={anchor
        // Hidden for the one frame before it is measured: it never shows at the wrong place.
        ? { top: place?.top ?? 0, left: place?.left ?? 0, maxHeight: place?.maxHeight, visibility: place ? undefined : 'hidden' }
        : { '--reader-card-above': `${above}px` } as CSSProperties}
      onMouseDown={keepSelection}
      onPointerDown={use}
      onPointerEnter={use}
      onFocus={use}
    >
      <div ref={body}>
      <div className="reader-card__header">
        <span className="reader-card__text">{text}</span>
        <button className="reader-card__close" onClick={onClose} aria-label={t('reader.wordPopup.close')}>×</button>
      </div>
      {card.kind === 'text'
        ? <TextBody card={card.text} text={text} picker={picker} setPicker={setPicker} />
        : <HighlightBody card={card.highlight} onClose={onClose} />}
      </div>
    </div>
  )
}

function TextBody({ card, text, picker, setPicker }: { card: TextCard; text: string; picker: boolean; setPicker: (v: boolean) => void }) {
  const { t } = useTranslation()
  const { translation, explain, save, translate, language: lang } = card
  // Not confirmed: the reader picks one first (Save waits for it). Otherwise the picker opens on Change.
  const pickerOpen = picker || !lang.confirmed
  const definitionMode = lang.confirmed && lang.native === lang.book
  const footer = !lang.confirmed
    ? t('reader.wordPopup.needsNativeLang')
    : definitionMode
      ? t('reader.wordPopup.definitionModeHint')
      : `${t('reader.wordPopup.translatingTo')} ${getLanguage(lang.native)?.nativeName || lang.native}`

  return (
    <>
      {translation && (
        <div className="reader-card__translation" aria-live="polite">
          {translation.loading ? t('reader.translationPopup.translating') : translation.failed ? t('reader.card.translateFailed') : translation.text}
        </div>
      )}
      {explain && (explain.loading || explain.text || explain.error) && (
        <div className="reader-card__explain" aria-live="polite">
          {explain.text || (explain.loading ? t('reader.explanationPopup.loading') : null)}
          {explain.error && <div className="reader-card__notice">{t('reader.card.explainFailed')}</div>}
        </div>
      )}
      {card.tooLong && <div className="reader-card__notice">{t('reader.selectionToolbar.tooLong')}</div>}

      <div className="reader-card__actions">
        {card.onHighlight && (
          <div className="selection-toolbar__colors">
            {HIGHLIGHT_COLORS.map(({ color, labelKey, hex }) => (
              <button key={color} className="selection-toolbar__color" style={{ background: hex }} onClick={() => card.onHighlight!(color)} title={t(labelKey)} aria-label={t(labelKey)} />
            ))}
          </div>
        )}
        {card.onExplain && (
          <Action icon="lightbulb" label={t('reader.selectionToolbar.explain')} onClick={card.onExplain} disabled={card.tooLong || explain?.loading} />
        )}
        {translate && <Action icon="translate" label={t('reader.card.translate')} onClick={translate.pick ? () => setPicker(true) : translate.run} text />}
        {card.onSpeak && text.trim().length <= 500 && (
          <button className="reader-card__action" onClick={card.onSpeak} title={t(SPEAK_LABEL[card.speakState ?? 'idle'])} aria-label={t(SPEAK_LABEL[card.speakState ?? 'idle'])} aria-busy={card.speakState === 'loading' || undefined}>
            <SpeakStateIcon state={card.speakState ?? 'idle'} />
          </button>
        )}
        <Action icon="content_copy" label={t('reader.selectionToolbar.copy')} onClick={card.onCopy} />
        {save && (save.saved
          ? <>
              <span className="reader-card__saved" aria-live="polite">
                <span className="material-icons-outlined" aria-hidden="true">check</span>
                {t('reader.wordPopup.savedStatus')}
              </span>
              {save.onRemove && <Action icon="delete_outline" label={t('reader.wordPopup.ignore')} onClick={save.onRemove} text />}
            </>
          : <Action icon="add_circle_outline" label={t('reader.card.saveToVocabulary')} onClick={save.onSave} disabled={save.busy || !lang.confirmed} text={t(save.saving ? 'reader.card.saving' : 'reader.card.save')} />)}
      </div>

      {(!translate || pickerOpen) && <div className="word-popup__lang-footer">
        <span className="word-popup__lang-label">{translate ? t('reader.wordPopup.translateTo') : footer}</span>
        {lang.confirmed && !translate && (
          <button className="word-popup__lang-change" onClick={() => setPicker(!picker)}>
            {definitionMode ? t('reader.wordPopup.translateTo') : t('reader.wordPopup.change')}
          </button>
        )}
        {pickerOpen && (
          <LangPicker exclude={translate || !lang.confirmed ? [lang.book] : [lang.native, lang.book]} onSelect={(code) => { lang.onChange(code); translate?.run(); setPicker(false) }} onCancel={() => setPicker(false)} />
        )}
      </div>}
    </>
  )
}

/** An icon button; `text`: a visible label too (true: the label itself). */
function Action({ icon, label, onClick, disabled, text }: { icon: string; label: string; onClick: () => void; disabled?: boolean; text?: ReactNode }) {
  return (
    <button className="reader-card__action" onClick={onClick} disabled={disabled} title={label} aria-label={label}>
      <span className="material-icons-outlined" aria-hidden="true">{icon}</span>
      {text && <span className="reader-card__action-text">{text === true ? label : text}</span>}
    </button>
  )
}

function LangPicker({ exclude, onSelect, onCancel }: { exclude: string[]; onSelect: (code: string) => void; onCancel: () => void }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [more, setMore] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  const keep = (l: LanguageEntry) => !exclude.includes(l.code)
  const found = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? LANGUAGES.filter((l) => keep(l) && (l.englishName.toLowerCase().includes(q) || l.nativeName.toLowerCase().includes(q) || l.code.startsWith(q))) : null
  }, [query])
  const option = (l: LanguageEntry) => (
    <button key={l.code} className="word-popup__lang-option" onClick={() => onSelect(l.code)}>
      <img src={getFlagUrl(l.code)} alt="" width="16" height="12" />
      <span className="word-popup__lang-native">{l.nativeName}</span>
      {l.englishName !== l.nativeName && <span className="word-popup__lang-english">{l.englishName}</span>}
    </button>
  )
  return (
    <div className="word-popup__lang-dropdown">
      <input
        ref={input}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); onCancel() }
          // Enter picks only an unambiguous first result: the only one, or one that starts with the query ("en" is not Slovenian).
          if (e.key === 'Enter' && found?.length) {
            const q = query.trim().toLowerCase()
            const f = found[0]
            if (found.length === 1 || [f.code, f.englishName, f.nativeName].some((s) => s.toLowerCase().startsWith(q))) onSelect(f.code)
          }
        }}
        placeholder={t('reader.wordPopup.searchLanguage')}
        className="word-popup__lang-search"
        autoComplete="off"
      />
      <div className="word-popup__lang-list">
        {found ? (found.length ? found.map(option) : <div className="word-popup__lang-empty">{t('reader.wordPopup.noResults')}</div>) : (
          <>
            <div className="word-popup__lang-section">{t('reader.wordPopup.popularLanguages')}</div>
            {POPULAR_LANGUAGES.filter(keep).map(option)}
            {more ? (
              <>
                <div className="word-popup__lang-section">{t('reader.wordPopup.allLanguages')}</div>
                {OTHER_LANGUAGES.filter(keep).map(option)}
              </>
            ) : <button type="button" className="word-popup__lang-more" onClick={() => setMore(true)}>{t('reader.wordPopup.moreLanguages')}</button>}
          </>
        )}
      </div>
    </div>
  )
}

function HighlightBody({ card, onClose }: { card: HighlightCard; onClose: () => void }) {
  const { t } = useTranslation()
  /** The note the card opened with: every write compares the draft with it, never with a later prop. */
  const from = useRef(card.note).current
  const [note, setNote] = useState(from ?? '')
  const save = () => { card.onDraft({ text: note, from }); onClose() }

  return (
    <>
      <div className="pdf-hl-popup__swatches" role="group" aria-label={t('reader.highlight.colors')}>
        {HIGHLIGHT_COLORS.map(({ color, hex }) => (
          <button key={color} type="button" className={`pdf-hl-popup__swatch${card.color === color ? ' pdf-hl-popup__swatch--active' : ''}`}
            style={{ background: hex }} aria-label={color} aria-pressed={card.color === color} onClick={() => card.onRecolor(color)} />
        ))}
      </div>
      <textarea
        className="note-editor__textarea"
        value={note}
        onChange={(e) => { setNote(e.target.value); card.onDraft({ text: e.target.value, from }) }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save() }}
        placeholder={t('reader.noteEditor.placeholder')}
        rows={3}
      />
      <div className="note-editor__footer">
        <button className="note-editor__delete" onClick={() => { card.onDraft(null); card.onDelete() }} title={t('reader.noteEditor.deleteHighlight')} aria-label={t('reader.noteEditor.deleteHighlight')}>
          <span className="material-icons-outlined" aria-hidden="true">delete_outline</span>
        </button>
        <div className="note-editor__actions">
          <button className="note-editor__cancel" onClick={() => { card.onDraft({ text: from ?? '', from }); onClose() }}>{t('reader.noteEditor.cancel')}</button>
          <button className="note-editor__save" onClick={save}>{t('reader.noteEditor.save')}</button>
        </div>
      </div>
    </>
  )
}
