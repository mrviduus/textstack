import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { LANGUAGES, POPULAR_LANGUAGES, OTHER_LANGUAGES, getLanguage, type LanguageEntry } from '@textstack/shared'
import type { HighlightColor } from '../../../../../packages/reader/src/highlights.mjs'
import { SpeakStateIcon } from '../../components/vocabulary/SpeakButton'
import { getFlagUrl } from '../../data/flags'
import { useTranslation } from '../../hooks/useTranslation'
import { COLOR_MAP } from '../decorationColors'
import { goBack, growOut } from './cardMotion'

export const HIGHLIGHT_COLORS: { color: HighlightColor; labelKey: string }[] = [
  { color: 'yellow', labelKey: 'reader.selectionToolbar.highlightYellow' },
  { color: 'green', labelKey: 'reader.selectionToolbar.highlightGreen' },
  { color: 'pink', labelKey: 'reader.selectionToolbar.highlightPink' },
  { color: 'blue', labelKey: 'reader.selectionToolbar.highlightBlue' },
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
  /** Highlights the selection and opens its note. */
  onNote?: () => void
  onCopy: () => void
  /** The text is on the clipboard: the icon says so, then the host closes the card. */
  copied?: boolean
  onSpeak?: () => void
  speakState?: SpeakState
  /** Absent: no Save (no server book, a text over the vocabulary's limit). */
  save?: { saved: boolean; busy: boolean; saving?: boolean; failed?: boolean; onSave: () => void; onRemove?: () => void }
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
  /** Opened by Note on a selection: the reader writes at once. */
  writing?: boolean
}

/** The highlight of a friend who shares the book (ADR-036): read only. */
export interface FriendCard { name: string; note: string | null }

interface Props {
  text: string
  /** Distance from the bottom of the screen: the bottom bar's height when it shows. */
  above: number
  /** Distance from the top of the screen for a card at the top: the top bar's height when it shows. */
  below?: number
  /** The word or the selection, in this document's coordinates. None (a highlight on touch): the card is at the bottom. */
  box?: Rect | null
  /** Where the card grows from and goes back to: `box`, also for a highlight on touch. */
  word?: Rect | null
  /** The word left its place (a page turn, a scroll), read when the card closes: it only fades. */
  wordGone?: RefObject<boolean>
  /** A wide screen with a mouse: next to `box`. Else at the bottom, or at the top when the bottom would cover `box`. */
  anchored?: boolean
  /** #2127: the selection changes (a handle moves): the card is hidden and lets touches pass. */
  away?: boolean
  /** The reader pressed something in the card. */
  onUse?: () => void
  onClose: () => void
  card: { kind: 'text'; text: TextCard } | { kind: 'highlight'; highlight: HighlightCard } | { kind: 'friend'; friend: FriendCard }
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
  const top = Math.min(view.h, Math.max(0, anchor.y))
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

/** The selection handles of a touch screen hang this far under the text. */
const HANDLE = 48
/** Room for a translation or the start of an explanation, which come after the card opens. */
const GOOD_ROOM = 240
/** Less than this shows no card worth reading, scrolled or not. */
const SMALL_ROOM = 120
export interface Dock { side: 'bottom' | 'top'; maxHeight: number }

/**
 * #2127: the edge of the screen for a card `h` high on touch: the bottom, else the top when the bottom would cover `box`
 * or the `under` px below it (a handle). With good room on no side: the side with more, when it is usable;
 * else the top (a selection of the whole page: its end stays visible). `view`: the screen between the bars. `last`: the
 * side of the same selection before it changed, kept while it has room. The height is capped to the free room: a card
 * that grows scrolls, it never moves.
 */
export function dockCard(box: Rect, h: number, view: { top: number; bottom: number }, under = GAP, last?: Dock['side']): Dock {
  const half = Math.round((view.bottom - view.top) / 2)
  const room = { bottom: view.bottom - MARGIN - (box.y + box.h + under), top: box.y - GAP - MARGIN - view.top }
  const good = (side: Dock['side']) => room[side] >= Math.min(Math.max(h, GOOD_ROOM), half)
  const more = room.bottom >= room.top ? 'bottom' : 'top'
  const side = last && good(last) ? last : good('bottom') ? 'bottom' : good('top') ? 'top' : room[more] >= SMALL_ROOM ? more : 'top'
  return { side, maxHeight: Math.min(half, room[side] >= SMALL_ROOM ? room[side] : MIN_ROOM) }
}

const CLOSE_MS_MIN = 3000
const CLOSE_MS_MAX = 8000
const CLOSE_MS_PER_WORD = 350
/** The ring turns at least this long: a fast save never flashes it. */
const RING_MS = 600
/** A card whose save succeeded: the ring closes, the circle fills and the tick draws (about 0.5 s), about 1 s to see it, then the card closes. */
const SAVED_MS = 1400

/**
 * #2041: when the card of a tapped word closes by itself: time to read what it shows. Null: it stays. A selection's card
 * stays (the reader picks a colour), and so does a card that still loads, explains, speaks, or asks for a language.
 */
export function closeAfter(card: TextCard): number | null {
  const { translation, explain, language } = card
  if (!card.tapped || !language.confirmed) return null
  if (translation?.loading || explain?.loading || explain?.text || explain?.error) return null
  if (card.save?.busy || card.save?.failed || (card.speakState ?? 'idle') !== 'idle') return null
  const words = (translation?.text ?? '').split(/\s+/).filter(Boolean).length
  return Math.min(CLOSE_MS_MAX, Math.max(CLOSE_MS_MIN, words * CLOSE_MS_PER_WORD))
}

/** The card's height with all its content in view, its own cap aside. */
function fullHeight(card: HTMLElement, body: HTMLElement) {
  const cs = getComputedStyle(card)
  return [cs.paddingTop, cs.paddingBottom, cs.borderTopWidth, cs.borderBottomWidth].reduce((h, px) => h + (parseFloat(px) || 0), body.offsetHeight)
}

const touches = (a: Rect, b: Rect) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h

/** The screen between the bars: the reader's own when they show, the system's (`useUnderBars`), the cookie banner. */
function viewBetween(topBar: number, bottomBar: number) {
  const root = getComputedStyle(document.documentElement)
  const px = (name: string) => parseFloat(root.getPropertyValue(name)) || 0
  // The bottom bar's height has the system bar in it.
  return { top: topBar + px('--bars-top'), bottom: innerHeight - px('--cookie-banner-height') - (bottomBar || px('--bars-bottom')) }
}

/**
 * The place of a card on touch (`dockCard`): chosen when the card opens, and again only when a selection that changed
 * stops, or the screen or the bars have another size. A scroll moves the selection and leaves the card. A changed selection that does
 * not touch the old one is new.
 */
function useDock(box: Rect | null, bars: { top: number; bottom: number }, selection: boolean, away: boolean, card: React.RefObject<HTMLDivElement | null>, body: React.RefObject<HTMLDivElement | null>) {
  const [dock, setDock] = useState<Dock | null>(null)
  const last = useRef<{ box: Rect; side: Dock['side']; selection: boolean; changed: boolean; screen: string } | null>(null)
  useLayoutEffect(() => {
    const was = last.current
    if (!box || !card.current || !body.current) {
      last.current = null
      return setDock(null)
    }
    if (away) {
      if (was) was.changed = true
      return
    }
    const screen = [innerWidth, innerHeight, bars.top, bars.bottom].join()
    const same = was?.selection && selection
    const resized = !!was && was.screen !== screen
    if (same && !was.changed && !resized) {
      was.box = box
      return
    }
    const next = dockCard(box, fullHeight(card.current, body.current), viewBetween(bars.top, bars.bottom), selection ? HANDLE : GAP, same && (resized || touches(was.box, box)) ? was.side : undefined)
    // Resized: this box is from before the new layout. The page sends the new one next: placed again then.
    last.current = { box, side: next.side, selection, changed: resized, screen }
    setDock(next)
  }, [box, away, selection, bars.top, bars.bottom])
  return dock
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
      const next = placeCard(anchor, { w: el.offsetWidth, h: fullHeight(el, inner) }, { w: innerWidth, h: innerHeight - bottomBar }, side)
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
 * at once, Explain inside it, then two even rows: mark it (colours, Note), and understand and keep it (the tools, Save). At the bottom or the top of the screen, never over the word
 * (`dockCard`), or next to the word on a wide screen with a mouse (`anchored`). Non-modal: the book stays readable and a new tap replaces what the card shows.
 * Closes on ×, Escape and a tap in the book (the host's `popupStep`), and by itself after a save, or for a tapped word
 * the reader does not use the card of (`closeAfter`).
 */
export function ReaderCard({ text, above, below = 0, box = null, word = box, wordGone, anchored = false, away = false, onClose, onUse, card }: Props) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const anchor = anchored ? box : null
  const place = usePlace(anchor, above, root, body)
  const dock = useDock(anchored ? null : box, { top: below, bottom: above }, card.kind === 'text' && !card.text.tapped, away, root, body)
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

  // Save is the last step: the card says so, then it goes. A word saved before (no save seen here) keeps its card: the
  // reader opened it to read or to remove the word. To undo a save: a tap on the word opens its card, with Remove.
  const content = card.kind === 'text' ? card.text : null
  const sending = !!content?.save?.saving
  // The ring of the text saved here turns on until its time is over, also when the server answered before.
  const [ring, setRing] = useState<string | null>(null)
  const ringFrom = useRef(0)
  useLayoutEffect(() => {
    if (sending) {
      ringFrom.current = Date.now()
      return setRing(text)
    }
    const timer = setTimeout(() => setRing(null), Math.max(0, ringFrom.current + RING_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [sending])
  const saving = sending || ring === text
  const savingText = useRef<string | null>(null)
  if (saving) savingText.current = text
  const justSaved = !saving && !!content?.save?.saved && savingText.current === text
  /** The reader touched the card after the save, or an explanation still comes: it stays. */
  const [heldFor, setHeldFor] = useState<string | null>(null)
  const explains = !!content?.explain?.loading
  const speaks = (content?.speakState ?? 'idle') !== 'idle'
  useEffect(() => { if (saving) setHeldFor(null) }, [saving])
  useEffect(() => {
    // `away`: the reader drags a handle of the selection, which a close would end.
    if (!justSaved || away || speaks || heldFor === text) return
    if (explains) return setHeldFor(text)
    const gone = setTimeout(() => close.current(), SAVED_MS)
    return () => clearTimeout(gone)
  }, [justSaved, away, speaks, explains, heldFor, text])
  const touch = () => { use(); if (justSaved) setHeldFor(text) }

  // It grows out of the word once its place is known, and goes back into it, whatever closes it.
  const now = useRef({ word, away })
  now.current = { word, away }
  const opening = useRef<Animation | null>(null)
  const placed = anchor ? !!place : !box || !!dock
  useLayoutEffect(() => {
    const el = root.current
    if (!placed || !el) return
    opening.current = growOut(el, now.current.word)
    return () => { if (!now.current.away) goBack(el, now.current.word, opening.current, !!wordGone?.current) }
  }, [placed])

  // A mouse down on a button would move the focus out of the book and end its selection. The card's text stays
  // selectable (the reader copies a translation or an explanation from it).
  const keepSelection = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) e.preventDefault()
  }

  return (
    <div
      ref={root}
      className={`reader-card${anchor ? ' reader-card--anchored' : dock?.side === 'top' ? ' reader-card--top' : ''}${away ? ' reader-card--away' : ''}`}
      role="dialog"
      aria-label={text}
      style={anchor
        // Unseen for the one frame before it is measured: it never shows at the wrong place. Not `visibility`: a note's field takes the focus in that frame.
        ? { top: place?.top ?? 0, left: place?.left ?? 0, maxHeight: place?.maxHeight, opacity: place ? undefined : 0 }
        : { '--reader-card-above': `${above}px`, '--reader-card-below': `${below}px`, maxHeight: dock?.maxHeight } as CSSProperties}
      onMouseDown={keepSelection}
      onPointerDown={touch}
      onPointerEnter={use}
      onFocus={touch}
      onClickCapture={onUse}
    >
      <div ref={body}>
      <div className="reader-card__header">
        <span className="reader-card__text">{text}</span>
        <button className="reader-card__close" onClick={onClose} aria-label={t('reader.wordPopup.close')}><span className="material-icons-outlined" aria-hidden="true">close</span></button>
      </div>
      {card.kind === 'text'
        ? <TextBody card={card.text} text={text} saving={saving} justSaved={justSaved} picker={picker} setPicker={setPicker} />
        : card.kind === 'highlight' ? <HighlightBody card={card.highlight} onClose={onClose} />
        : (<>
          {card.friend.note && <div className="reader-card__explain">{card.friend.note}</div>}
          <div className="reader-card__notice">{t('v2Reader.friendMarked', { name: card.friend.name })}</div>
        </>)}
      </div>
    </div>
  )
}

function TextBody({ card, text, saving, justSaved, picker, setPicker }: { card: TextCard; text: string; saving: boolean; justSaved: boolean; picker: boolean; setPicker: (v: boolean) => void }) {
  const { t } = useTranslation()
  const { translation, explain, save, translate, language: lang } = card
  // Not confirmed: the reader picks one first (Save waits for it). Otherwise the picker opens on Change.
  const pickerOpen = picker || !lang.confirmed
  const remove = save?.saved && !saving ? save.onRemove : undefined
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
          {translation.loading ? t('reader.translationPopup.translating') : translation.failed ? t('reader.card.translateFailed') : <span className="reader-card__arrived">{translation.text}</span>}
        </div>
      )}
      {translate && (
        <button className="reader-card__translate" onClick={translate.pick ? () => setPicker(true) : translate.run}>
          <span className="material-icons-outlined" aria-hidden="true">translate</span>{t('reader.card.translate')}
        </button>
      )}
      {explain && (explain.loading || explain.text || explain.error) && (
        <div className="reader-card__explain" aria-live="polite">
          {explain.text ? <span className="reader-card__arrived">{explain.text}</span> : (explain.loading ? t('reader.explanationPopup.loading') : null)}
          {explain.error && <div className="reader-card__notice">{t('reader.card.explainFailed')}</div>}
        </div>
      )}
      {card.tooLong && <div className="reader-card__notice">{t('reader.selectionToolbar.tooLong')}</div>}

      {save?.failed && !saving && <div className="reader-card__notice" role="alert">{t('reader.card.saveFailed')}</div>}

      {/* They stay at the card's bottom edge while a long explanation scrolls above. Not with the language list: it is as high as the card. */}
      <div className={`reader-card__foot${pickerOpen ? '' : ' reader-card__foot--pinned'}`}>
        {(card.onHighlight || card.onNote) && (
          <div className="reader-card__marks">
            {card.onHighlight && <Hues label={(key) => t(key)} onPick={card.onHighlight} />}
            {card.onNote && <Action icon="edit_note" label={t('reader.selectionToolbar.note')} onClick={card.onNote} />}
          </div>
        )}
        <div className="reader-card__actions">
          {card.onExplain && (
            <Action icon="lightbulb" label={t('reader.selectionToolbar.explain')} onClick={card.onExplain} disabled={card.tooLong || explain?.loading} waiting={explain?.loading} />
          )}
          {card.onSpeak && text.trim().length <= 500 && (
            <button className="reader-card__action" onClick={card.onSpeak} title={t(SPEAK_LABEL[card.speakState ?? 'idle'])} aria-label={t(SPEAK_LABEL[card.speakState ?? 'idle'])} aria-busy={card.speakState === 'loading' || undefined}>
              <span key={card.speakState ?? 'idle'} className={`reader-card__icon${(card.speakState ?? 'idle') === 'idle' ? '' : ' reader-card__icon--new'}`}><SpeakStateIcon state={card.speakState ?? 'idle'} size={22} /></span>
            </button>
          )}
          <Action icon={card.copied ? 'check' : 'content_copy'} fresh={card.copied} label={t('reader.selectionToolbar.copy')} onClick={card.onCopy} />
          {/* The live region is outside the button: a disabled one may not be read. */}
          {save && <div className="reader-card__keep" aria-live="polite"><SaveButton state={saving ? 'saving' : save.saved ? 'saved' : 'idle'} now={justSaved} disabled={save.busy || !lang.confirmed} onSave={save.onSave} /></div>}
        </div>

        {(!translate || pickerOpen || remove) && <div className="word-popup__lang-footer">
          {(!translate || pickerOpen) && <span className="word-popup__lang-label">{translate ? t('reader.wordPopup.translateTo') : footer}</span>}
          {lang.confirmed && !translate && (
            <button className="word-popup__lang-change" onClick={() => setPicker(!picker)}>
              {definitionMode ? t('reader.wordPopup.translateTo') : t('reader.wordPopup.change')}
            </button>
          )}
          {/* At once after a save too: the reader may change their mind. */}
          {remove && <button className="reader-card__remove" onClick={remove} title={t('reader.card.remove')} aria-label={t('reader.card.remove')}>{t('reader.card.removeShort')}</button>}
          {pickerOpen && (
            <LangPicker exclude={translate || !lang.confirmed ? [lang.book] : [lang.native, lang.book]} onSelect={(code) => { lang.onChange(code); translate?.run(); setPicker(false) }} onCancel={() => setPicker(false)} />
          )}
        </div>}
      </div>
    </>
  )
}

/**
 * The card's main action, one element from the plus to the tick, so the icon changes and never jumps: the ring turns while
 * the word saves, closes, and the tick draws in it. `now`: saved in front of the reader; a word saved before only shows its tick.
 */
function SaveButton({ state, now, disabled, onSave }: { state: 'idle' | 'saving' | 'saved'; now: boolean; disabled: boolean; onSave: () => void }) {
  const { t } = useTranslation()
  const idle = state === 'idle'
  return (
    <button className={`reader-card__save reader-card__save--${state}${now ? ' reader-card__save--now' : ''}`} onClick={onSave} disabled={!idle || disabled}
      title={idle ? t('reader.card.saveToVocabulary') : undefined} aria-label={idle ? t('reader.card.saveToVocabulary') : undefined}>
      <span className="reader-card__save-shape" />
      <span className="reader-card__save-label" aria-hidden="true">{t('reader.card.save')}</span>
      <svg className="save-icon" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
        <circle className="save-icon__ring" cx="12" cy="12" r="10" pathLength="1" />
        <path className="save-icon__tick" d="M7.9 12.3l2.8 2.8 5.5-5.5" pathLength="1" />
      </svg>
      {!idle && <span className="reader-card__save-status">{t(state === 'saving' ? 'reader.card.saving' : 'reader.wordPopup.savedStatus')}</span>}
    </button>
  )
}

/** An icon button. `fresh`: its icon changed now. `waiting`: its answer is on the way. */
function Action({ icon, label, onClick, disabled, fresh, waiting }: { icon: string; label: string; onClick: () => void; disabled?: boolean; fresh?: boolean; waiting?: boolean }) {
  return (
    <button className={`reader-card__action${waiting ? ' reader-card__action--waiting' : ''}`} onClick={onClick} disabled={disabled} title={label} aria-label={label} aria-busy={waiting || undefined}>
      <span key={icon} className={`material-icons-outlined${fresh ? ' reader-card__icon--new' : ''}`} aria-hidden="true">{icon}</span>
    </button>
  )
}

/** The four colours, as they look on the page of this theme. `chosen`: the colour of a highlight that is there. */
function Hues({ chosen, label, onPick }: { chosen?: HighlightColor; label: (labelKey: string, color: HighlightColor) => string; onPick: (color: HighlightColor) => void }) {
  return HIGHLIGHT_COLORS.map(({ color, labelKey }) => (
    <button key={color} type="button" className="reader-card__hue" onClick={() => onPick(color)} title={label(labelKey, color)} aria-label={label(labelKey, color)} aria-pressed={chosen && chosen === color}>
      <span style={{ background: COLOR_MAP[color] }} />
    </button>
  ))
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
      <div className="reader-card__marks" role="group" aria-label={t('reader.highlight.colors')}>
        <Hues chosen={card.color} label={(_, color) => color} onPick={card.onRecolor} />
      </div>
      <textarea
        className="note-editor__textarea"
        autoFocus={card.writing}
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
