import { useEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react'
import type { Popup } from '../../../../../packages/reader/src/wordPopup.mjs'
import { saveOutcome } from '../../../../../packages/reader/src/vocabSave.mjs'
import { useNativeLanguage } from '../../context/NativeLanguageContext'
import { useAuth } from '../../context/AuthContext'
import { useReaderVocabulary } from '../hooks/useReaderVocabulary'
import { useExplain } from '../hooks/useExplain'
import { platform } from '../../platform'
import { still } from '../../lib/motion'
import { emitDataChange } from '../../lib/dataEvents'
import { normalizeVocabKey, tokenizeVocabWords } from '../../lib/vocabKey'
import { translate } from '../../api/translation'
import { Toast } from '../../components/Toast'
import { useTranslation } from '../../hooks/useTranslation'
import { ReaderCard } from './ReaderCard'
import { GROW_MS } from './cardMotion'
import type { HighlightColor, HighlightItem } from '../../../../../packages/reader/src/highlights.mjs'
import type { MarkWord } from '../../../../../packages/reader/src/wordMarks.mjs'
import { markWordsOf } from '../../../../../packages/reader/src/vocabWords.mjs'
import { createListener, spokenOf } from '../../../../../packages/reader/src/listen.mjs'
import { useTts } from '../../hooks/useTts'
import { explainApi, MAX_VOCABULARY_TEXT, ttsHasVoice, type BookWord } from '@textstack/shared'

/** #1312: the highlight a tap opened (`popup.kind === 'highlight'`), as the host knows it, and what its editor does. */
export interface HighlightEditor {
  item: HighlightItem
  /** The host's note (the page holds none); null: none. */
  note: string | null
  onRecolor: (color: HighlightColor) => void
  /** The draft as typed, Save's and Cancel's included (null: Delete, nothing to write): the host writes a changed one whatever closes the editor. */
  onDraft: (draft: { text: string; from: string | null } | null) => void
  onDelete: () => void
  /** Just made by Note: its field takes the focus. */
  writing?: boolean
}

interface Props {
  /** What is open (wordPopup.mjs `popupStep`, run by the host on the page's messages). */
  popup: Popup | null
  /** The card's distance from the bottom of the screen: the bottom bar's height when it shows. */
  above: number
  /** Its distance from the top when it is there: the top bar's height when it shows. */
  below?: number
  /** The page's frame: the word's place on the screen is the page's rect plus the frame's offset. */
  frame?: RefObject<HTMLIFrameElement | null>
  /** The word of the card that closes left its place (a page turn, a scroll): the card fades, it does not go to the word. */
  wordGone?: RefObject<boolean>
  /** A wide screen with a mouse: the card opens next to the word. Else at the bottom or the top, off the word. */
  anchored?: boolean
  /** `opened.lang` through readLang, else `en` (the legacy reader's default). */
  bookLanguage: string
  /** #1271: the language whose saved words are marked and filled (savesWords' rule); null: none (a language that does not read). */
  marksLanguage?: string | null
  /** The server book on screen (the production route): a tapped word is saved to the vocabulary with it. None: nothing is saved (the dev route). */
  bookId?: string
  /** Its title as the page read it (untrusted: React text, and the example's `bookTitle`, clipped by the save). */
  bookTitle?: string
  /** #1957: the chapter key of a spine file (the synced Contents' key), or null when the file cannot tell: never a guess. */
  chapterOf?: (section: number) => string | null
  /** The toolbar's Highlight in the colour chosen; absent where the host offers none (an image or PDF book, the server's highlights not in yet). */
  onHighlight?: (color: HighlightColor) => void
  /** Note on a selection: the host highlights it, then opens that highlight's editor. */
  onNote?: () => void
  /** #1312: the editor of the highlight tapped, when the host knows it. */
  highlight?: HighlightEditor | null
  /** ADR-036: the friend's highlight tapped: its text and note, read only. */
  friend?: { id: string; name: string; text: string; note: string | null } | null
  /**
   * #1271: the reader's saved words as the page marks them, each time they change (loaded, saved, a translation
   * backfilled): `useReaderVocabulary` reads them once per mount, keeps them in memory and fills missing translations once.
   */
  onMarks?: (words: MarkWord[]) => void
  /** The reader saved this word, or brought it back, in the book `bookId`. */
  onWordSaved?: (bookId: string, word: BookWord) => void
  onWordRemoved?: (id: string) => void
  /** The word popup or the toolbar closed (`selectionDone` false), or the selection's actions are done (true): the page's selection goes, and the toolbar if it is still what is open (never a newer word popup). */
  onClose: (selectionDone: boolean) => void
  /** #1272: the language the book is spoken in (listen.mjs `ttsLang`); null: no Listen (Ukrainian, no language). */
  lang?: string | null
  /** The chosen speed (listen.mjs `TTS_SPEEDS`). */
  ttsSpeed?: number
  /** The range spoken (the page underlines it, `speaking`), null when the speech ended or stopped. */
  onSpoken?: (range: { cfi: string; index: number } | null) => void
}

/** How long a card shows that its text is copied. */
const COPIED_MS = 700

/**
 * #2126: what a card is about: the place in the book (its section and CFI), not the message that named it. The page sends
 * a selection again each time it moves on the screen; the same words elsewhere in the book are another place. A PDF has
 * no CFI: the page, the words and their sentence. Not the key of a kept translation or explanation (its text is).
 */
const placeOf = (p: Extract<Popup, { kind: 'word' | 'selection' }>, bookId?: string) =>
  JSON.stringify([bookId, p.kind, p.index, p.cfi ?? p.sentence, p.kind === 'word' ? p.word : p.text])

/**
 * The reading screen's one card (#1485's decision, on the web and Android): a tapped word, a selection and a tapped
 * highlight open it at the bottom of the screen. It shows the translation at once, streams Explain inside it, and saves
 * to the vocabulary only on Save. Listen (#1272): the legacy `useTts`, the page marking the range spoken. The vocabulary
 * is `useReaderVocabulary` (guests' words, the session minted on the third, nudges at 3 and 10).
 */
export function ReaderPopups({ popup, above, below, frame, wordGone, anchored = false, bookLanguage, marksLanguage = bookLanguage, bookId, bookTitle, chapterOf, onHighlight, onNote, highlight, friend, onMarks, onWordSaved, onWordRemoved, onClose, lang = null, ttsSpeed = 1, onSpoken }: Props) {
  const { t } = useTranslation()
  const { openAuthModal } = useAuth()
  const { nativeLanguage, setNativeLanguage, hasConfirmedLanguage, translates } = useNativeLanguage()
  // The word's rect in this document (the page's rects are in the frame's viewport), again when the window resizes (the
  // frame moves). Kept while the rect is the same: a selection sent again in place keeps the card's side.
  const [resized, setResized] = useState(0)
  useEffect(() => {
    const onResize = () => setResized((n) => n + 1)
    addEventListener('resize', onResize)
    return () => removeEventListener('resize', onResize)
  }, [])
  // A highlight's card is next to its passage with a mouse only. Its editor stays open, where it opened, while the book
  // scrolls: a note is never lost to a move, and the page sends no new rect for it. On touch it is at the bottom.
  const at = popup && (popup.kind !== 'highlight' || popup.rect?.w > 0) ? popup.rect : null
  const word = useMemo(() => {
    if (!at) return null
    const f = frame?.current?.getBoundingClientRect()
    return { x: at.x + (f?.left ?? 0), y: at.y + (f?.top ?? 0), w: at.w, h: at.h }
  }, [at?.x, at?.y, at?.w, at?.h, resized])
  const box = popup?.kind === 'highlight' && !anchored ? null : word

  // What the card is about: a tapped word or a selection (a highlight has its own body).
  const subject = popup?.kind === 'word' || popup?.kind === 'selection' ? popup : null
  const text = popup?.kind === 'word' ? popup.word : popup?.kind === 'selection' ? popup.text : ''
  const sentence = subject?.sentence || undefined
  const place = subject && placeOf(subject, bookId)
  // Another word: a new card, that grows out of it. A selection keeps the card it has: its handles move, or it is the
  // word just tapped (a double-click on a saved word is `word`, then `selection`).
  const opened = useRef<{ key: string; kind: 'word' | 'selection'; text: string } | null>(null)
  const was = opened.current
  opened.current = !subject || !place ? null : {
    key: subject.kind === 'word' ? place : was && (was.kind === 'selection' || was.text === text) ? was.key : 'selection',
    kind: subject.kind, text,
  }
  // A selection sent again only moved on the screen: the same card. A word is sent by a tap only: tapped again, it is
  // asked again (a failed translation), and its card has its full time again.
  const about = useMemo(() => (place ? { place } : null), [subject?.kind === 'word' ? subject : place])
  // #2107: translation off, and the reader tapped Translate: this text only.
  const [askedFor, setAskedFor] = useState<string | null>(null)
  const asked = !!place && askedFor === place
  // As ReaderHighlights' resolveTargetLang: null (definition mode) when the reader's language is the book's, or when
  // the reader wants no translation.
  const targetLang = (translates || asked) && nativeLanguage !== bookLanguage ? nativeLanguage : null
  const tooLong = popup?.kind === 'selection' && !!popup.tooLong

  // The translation, at once, for a word and a selection alike. Keyed by the request: a new text (or language) shows
  // loading from its first frame, never the previous translation.
  const request = useMemo(() => (about && targetLang && !tooLong ? { about, targetLang } : null), [about, targetLang, tooLong])
  const [fetched, setFetched] = useState<{ for: unknown; text: string | null; failed: boolean } | null>(null)
  const shown = fetched?.for === request ? fetched : null
  useEffect(() => {
    if (!request) return
    const ctrl = new AbortController()
    translate(text, bookLanguage, request.targetLang, ctrl.signal, { sentence })
      .then((r) => { if (!ctrl.signal.aborted) setFetched({ for: request, text: r?.translatedText ?? null, failed: !r?.translatedText }) })
      .catch(() => { if (!ctrl.signal.aborted) setFetched({ for: request, text: null, failed: true }) })
    return () => ctrl.abort()
  }, [request, bookLanguage])

  // Explain streams into the card. A word with nothing to translate (the reader's own language, or translation off) is
  // explained at once, tapped or selected (#2128: a long press is the way to a new word). A PDF's selection (no CFI) is
  // not: there a tap on the word does it. Translation off: in the language of the book.
  const explaining = useExplain()
  /** The reader pressed Explain: only then a failure is said (the automatic one fails silently, as before). */
  const [explainAsked, setExplainAsked] = useState(false)
  // What the reader selected is explained whole, never by its first word (#2129). Over 100 characters it is a passage (the
  // API's rule, ExplainPrompt): its own context.
  const trimmed = text.trim()
  const oneWord = !/\s/.test(trimmed) && tokenizeVocabWords(trimmed).length === 1
  const target = oneWord ? tokenizeVocabWords(trimmed)[0].word : trimmed
  const atOnce = popup?.kind === 'word' || (popup?.kind === 'selection' && !!popup.cfi && oneWord)
  const question = { word: target, sentence: trimmed.length <= 100 && sentence ? sentence : trimmed, targetLang: translates ? nativeLanguage : bookLanguage }
  // The answer is the card's that asked: another one has none, from its first frame.
  const [explainedFor, setExplainedFor] = useState<object | null>(null)
  const explain = about && explainedFor === about ? explaining : { explanation: null, isLoading: false, error: null }
  const runExplain = () => {
    if (!target) return
    setExplainedFor(about)
    void explaining.explain(question)
  }
  useEffect(() => {
    explaining.reset()
    setExplainedFor(null)
    setExplainAsked(false)
    if (atOnce && (!translates || (!targetLang && hasConfirmedLanguage))) runExplain()
  }, [about])

  // Save is the reader's choice (a button), never a tap's side effect. A word, a phrase or a sentence, up to the
  // vocabulary's limit; with its sentence, the book and the translation the card shows.
  const vocab = useReaderVocabulary(marksLanguage, translates ? targetLang : null)
  const { vocabMap, addWord, updateTranslation, recordSavedWord, loaded, loadFailed, retryLoad } = vocab
  // The word saved in this card: its line in the book draws when the card is gone, or has changed to another text.
  const [savedHere, setSavedHere] = useState<string | null>(null)
  const holdsMarks = !!savedHere && (!place || savedHere === place)
  // The card is about another text, or is gone and back in the word: the next card at this place holds nothing.
  useEffect(() => {
    const drop = () => setSavedHere((s) => (s === place ? s : null))
    if (place) return drop()
    const timer = setTimeout(drop, still() ? 0 : GROW_MS)
    return () => clearTimeout(timer)
  }, [place])
  useEffect(() => {
    if (holdsMarks) return
    onMarks?.(markWordsOf([...vocabMap].map(([word, v]) => ({ word, stage: v.stage, translation: v.translation }))))
  }, [vocabMap, holdsMarks])
  const [saving, setSaving] = useState<string | null>(null)
  const [deleted, setDeleted] = useState<{ id: string; word: string; kept: () => void } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  /** The card whose save failed: it says so and stays. */
  const [failedAt, setFailedAt] = useState<string | null>(null)
  useEffect(() => setFailedAt(null), [place])
  const placeNow = useRef(place)
  placeNow.current = place
  const saveText = text.trim()
  /** Words removed on this screen: a Save after that is a change of mind, so the word comes back with no question. */
  const removedHere = useRef(new Set<string>())
  const save = async () => {
    // Not before the reader's words are in: a word already saved would get another example.
    if (!loaded) return loadFailed ? retryLoad() : undefined
    if (!bookId || vocab.isKnown(saveText)) return
    setSaving(saveText)
    setSavedHere(place)
    setFailedAt(null)
    // The tapped word's own file, not the page on screen: a turn or a scroll while the card is open changes nothing.
    const section = popup && 'index' in popup ? popup.index : null
    // #2107: a text with no translation keeps its explanation, or its flashcard has no back side. Not on the card yet
    // (a phrase, a quick Save): asked for here, so a closed card does not stop it. No answer: saved without it.
    const translation = shown && !shown.failed ? shown.text : null
    const definition = (translates && targetLang) || translation ? null
      : explain.explanation && !explain.isLoading && !explain.error ? explain.explanation
        : await explainApi.explain(question, AbortSignal.timeout(10_000)).then((r) => r.explanation, () => null)
    const asked = vocab.identity()
    const chapterKey = section !== null && chapterOf ? chapterOf(section) : null
    const kept = (id: string) => onWordSaved?.(bookId, {
      id, word: saveText, translation, definition, sentence: sentence || null, contextualTranslation: null,
      chapterKey, chapterKeys: chapterKey ? [chapterKey] : [], retired: false,
    })
    addWord({
      word: saveText, language: bookLanguage, userBookId: bookId, sentence,
      chapterId: chapterKey,
      bookTitle: bookTitle || undefined, nativeLanguage, translation,
      definition,
    }).then(async (resp) => {
      const o = saveOutcome(resp)
      if (o.kind !== 'deleted') return resp?.word ? kept(resp.word.id) : undefined
      if (!removedHere.current.has(normalizeVocabKey(saveText))) return setDeleted({ id: o.id, word: saveText, kept: () => kept(o.id) })
      recordSavedWord(await platform.vocabulary.restoreWord(o.id), asked)
      kept(o.id)
      emitDataChange('vocabulary')
    }).catch(() => {
      setSavedHere((s) => (s === place ? null : s))
      // The card is gone: a toast says it.
      if (placeNow.current === place) setFailedAt(place)
      else setToast(t('reader.card.saveFailed'))
    })
      .finally(() => setSaving((s) => (s === saveText ? null : s)))
  }
  // TR-2: the translation fills a saved word that has none, in the language the card opened in.
  const openedLang = useMemo(() => targetLang, [about, hasConfirmedLanguage, asked])
  useEffect(() => {
    if (subject && shown?.text && !shown.failed && targetLang === openedLang) updateTranslation(saveText, shown.text)
  }, [about, shown?.text, vocabMap])
  const restore = async () => {
    if (!deleted) return
    setDeleted(null)
    try {
      const asked = vocab.identity()
      recordSavedWord(await platform.vocabulary.restoreWord(deleted.id), asked)
      deleted.kept()
      emitDataChange('vocabulary')
    } catch {
      setToast(t('reader.vocab.restoreFailed'))
    }
  }
  /** The saved card's id (this book's language), for Remove. */
  const removable = subject ? vocabMap.get(normalizeVocabKey(saveText))?.id : undefined

  // #1272: Listen, a word or a selection, played here (the page has no network); the page marks the range while it is
  // fetched and played. listen.mjs `createListener` owns the phase (one rule for both hosts); this renders it. No word
  // timestamps (their request takes the same rate-limit permits, and nothing here tracks words). Unmounting (a new open)
  // stops it.
  const tts = useTts()
  const ttsRef = useRef({ tts, lang, ttsSpeed, onSpoken })
  ttsRef.current = { tts, lang, ttsSpeed, onSpoken }
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [listener] = useState(() => createListener({
    speak: (text, done) => {
      const { tts: x, lang: l, ttsSpeed: speed } = ttsRef.current
      return l ? x.speak(text, l, speed, { timestamps: false, onEnd: done }) : false
    },
    stop: () => ttsRef.current.tts.stop(),
    mark: (at) => ttsRef.current.onSpoken?.(at?.cfi ? { cfi: at.cfi, index: at.index } : null),
    changed: rerender,
    // #1347: no voice for the language is no failure to report: Listen just goes.
    failed: () => { const l = ttsRef.current.lang; if (!l || ttsHasVoice(l)) setToast(t('reader.listenFailed')) },
  }))
  const canListen = !!lang && ttsHasVoice(lang)
  useEffect(() => () => listener.stop(), [])
  // The word popup or toolbar that started a Listen closed (or another opened): its speech stops, its mark goes.
  useEffect(() => {
    listener.follow(spokenOf(popup))
  }, [popup])
  // What Listen speaks for what is open (the popup or the toolbar: one at a time).
  const spoken = spokenOf(popup)

  const close = () => onClose(popup?.kind === 'selection')
  // Copied: time to see the tick, then the card goes. Another card, a selection that changes, or a card the reader uses again is not closed.
  const [copiedAt, setCopiedAt] = useState<string | null>(null)
  const closeNow = useRef(close)
  closeNow.current = close
  const changing = popup?.kind === 'selection' && !!popup.changing
  useEffect(() => {
    if (!copiedAt || changing) return
    if (copiedAt !== place) return setCopiedAt(null)
    const timer = setTimeout(() => closeNow.current(), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copiedAt, place, changing])
  /** #2109: said only when it is true: the clipboard can refuse, or be absent. */
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedAt(place)
      setToast(t('reader.card.copied'))
    } catch {
      setToast(t('reader.card.copyFailed'))
    }
  }

  return (
    <>
      {subject && (
        <ReaderCard
          key={opened.current?.key}
          text={text}
          above={above}
          below={below}
          box={box}
          word={word}
          wordGone={wordGone}
          anchored={anchored}
          away={changing}
          onUse={() => setCopiedAt(null)}
          onClose={close}
          card={{ kind: 'text', text: {
            tapped: popup?.kind === 'word',
            translation: targetLang && !tooLong ? { text: shown?.text ?? null, loading: !shown, failed: !!shown?.failed } : null,
            explain: { text: explain.explanation, loading: explain.isLoading, error: explainAsked || !translates ? explain.error : null },
            onExplain: () => { setExplainAsked(true); runExplain() },
            translate: !translates && !asked && !tooLong
              ? { pick: !hasConfirmedLanguage || nativeLanguage === bookLanguage, run: () => setAskedFor(place) }
              : undefined,
            onHighlight: popup?.kind === 'selection' && onHighlight ? (color) => { onHighlight(color); onClose(false) } : undefined,
            onNote: popup?.kind === 'selection' && onNote ? () => { onNote(); onClose(false) } : undefined,
            onCopy: () => { void copy() },
            copied: !!place && copiedAt === place,
            onSpeak: canListen ? () => listener.press(spoken) : undefined,
            speakState: listener.state(spoken),
            tooLong,
            save: bookId && saveText.length <= MAX_VOCABULARY_TEXT ? {
              saved: vocab.isKnown(saveText),
              busy: saving === saveText || (!loaded && !loadFailed),
              saving: saving === saveText,
              failed: failedAt === place,
              onSave: save,
              onRemove: removable ? () => {
                removedHere.current.add(normalizeVocabKey(saveText))
                void vocab.removeWord(removable, saveText).then(() => { setSavedHere(null); onWordRemoved?.(removable) }).catch(() => setToast(t('reader.vocab.removeFailed')))
              } : undefined,
            } : undefined,
            language: { native: nativeLanguage, book: bookLanguage, confirmed: hasConfirmedLanguage || !translates, onChange: setNativeLanguage },
          } }}
        />
      )}
      {popup?.kind === 'highlight' && highlight?.item.id === popup.id && (
        // Keyed: its note field starts from the highlight's note, once.
        <ReaderCard
          key={popup.id}
          text={highlight.item.text}
          above={above}
          box={box}
          word={word}
          wordGone={wordGone}
          anchored={!!box}
          onClose={() => onClose(false)}
          card={{ kind: 'highlight', highlight: {
            color: highlight.item.color, note: highlight.note, onRecolor: highlight.onRecolor, onDraft: highlight.onDraft, writing: highlight.writing,
            onDelete: () => { highlight.onDelete(); onClose(false) },
          } }}
        />
      )}
      {popup?.kind === 'highlight' && friend?.id === popup.id && (
        <ReaderCard key={popup.id} text={friend.text} above={above} box={box} word={word} wordGone={wordGone} anchored={!!box} onClose={() => onClose(false)} card={{ kind: 'friend', friend }} />
      )}
      {vocab.idbUnavailable && (
        <Toast
          message={t('reader.idbUnavailable')}
          duration={5000}
          onClose={vocab.dismissIdbUnavailable}
          onClick={() => { vocab.dismissIdbUnavailable(); openAuthModal() }}
        />
      )}
      {vocab.guestNudge && (
        <Toast
          message={t(vocab.guestNudge === 'ten' ? 'guest.nudgeTen' : 'guest.nudgeThree')}
          duration={6000}
          onClose={vocab.dismissGuestNudge}
          action={{ label: t('guest.nudgeCta'), onClick: () => openAuthModal('register') }}
        />
      )}
      {deleted && (
        <Toast
          message={t('reader.vocab.deletedEarlier', { word: deleted.word })}
          duration={6000}
          onClose={() => setDeleted(null)}
          action={{ label: t('reader.vocab.restore'), onClick: () => { void restore() } }}
        />
      )}
      {toast && <Toast message={toast} duration={3500} onClose={() => setToast(null)} />}
    </>
  )
}
