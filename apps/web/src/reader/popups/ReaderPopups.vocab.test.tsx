import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Popup } from '../../../../../packages/reader/src/wordPopup.mjs'

// A word or a phrase is saved to the vocabulary on Save only (useReaderVocabulary), and each answer is shown.

const auth: { isAuthenticated: boolean; isGuest: boolean; user?: { id: string }; ensureSession: () => Promise<void>; openAuthModal: () => void } =
  { isAuthenticated: true, isGuest: false, user: { id: 'u1' }, ensureSession: vi.fn(async () => {}), openAuthModal: vi.fn() }
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ ...auth, waitForSession: async () => {} }),
}))
vi.mock('../../context/GuestLimitsContext', () => ({ useGuestLimits: () => ({ commitmentThreshold: 3 }) }))
const native = { nativeLanguage: 'uk', hasConfirmedLanguage: true, translates: true, setNativeLanguage: vi.fn() }
vi.mock('../../context/NativeLanguageContext', () => ({ useNativeLanguage: () => native }))

const api = {
  saveWord: vi.fn(),
  getReaderVocab: vi.fn(),
  updateWord: vi.fn(),
  restoreWord: vi.fn(),
}
vi.mock('../../api/vocabulary', () => ({
  saveWord: (...a: unknown[]) => api.saveWord(...a),
  getReaderVocab: (...a: unknown[]) => api.getReaderVocab(...a),
  updateWord: (...a: unknown[]) => api.updateWord(...a),
  restoreWord: (...a: unknown[]) => api.restoreWord(...a),
  deleteWord: vi.fn(),
}))
let translation: (v: unknown) => void
/** #1271: what the hook's backfill (word, from, to) is answered; unset, it never answers. */
let backfill: ((a: unknown[]) => unknown) | null = null
vi.mock('../../api/translation', () => ({
  // The popup's own request (it passes a signal) resolves through `translation`; the hook's backfill (three
  // arguments) never answers, so a test sees only the popup's translation path.
  translate: (...a: unknown[]) => new Promise((r) => { if (a.length > 3) translation = r; else if (backfill) r(backfill(a)) }),
}))
const pending: Record<string, { id: string }> = {}
vi.mock('../../lib/offlineDb', async (orig) => ({
  ...(await orig<object>()),
  getCachedExplain: async () => null,
  cacheExplain: async () => {},
  addPendingVocabWord: async (w: { id: string }) => { pending[w.id] = w },
  listPendingVocabWords: async () => Object.values(pending),
  countPendingVocabWords: async () => Object.keys(pending).length,
  deletePendingVocabWord: async (id: string) => { delete pending[id] },
}))

/** What the card asked to explain: the word and the language of the answer. */
const explained: { word: string; targetLang?: string }[] = []
let explainFails = false
const oneShot = vi.fn(async (q: { word: string }, _: unknown) => ({ explanation: `about ${q.word}`, cached: false }))
vi.mock('@textstack/shared', async (orig) => {
  const real = await orig<typeof import('@textstack/shared')>()
  return { ...real, explainApi: { ...real.explainApi, explain: (...a: Parameters<typeof oneShot>) => oneShot(...a) } }
})
vi.mock('../../lib/sse', () => ({
  SseUnsupportedError: class extends Error {},
  postSse: async (_: string, req: { word: string; targetLang?: string }, on: (e: { event: string; data: string }) => void) => {
    explained.push({ word: req.word, targetLang: req.targetLang })
    if (explainFails) throw new Error('down')
    on({ event: 'delta', data: `about ${req.word}` })
    on({ event: 'done', data: '{}' })
  },
}))

import { ReaderPopups } from './ReaderPopups'

// A V2 card always has its language (the reader marks and fills by it).
const card = (word: string, extra: object = {}) => ({ id: `id-${word}`, word, stage: 0, translation: null, language: 'en', ...extra })
const saved = (word: string) => ({ outcome: 'srs', word: card(word), lookupId: null, tapsRemaining: null, pendingId: null, reason: null })
const popup = (w: string): Popup => ({ kind: 'word', index: 0, word: w, sentence: `By the ${w}.`, cfi: null, rect: { x: 400, y: 100, w: 30, h: 10 } })
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

function show(w: string, props: { bookId?: string; chapterOf?: (section: number) => string | null } = { bookId: 'book-1' }) {
  const el = (p: Popup) => <ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" onClose={() => {}} {...props} popup={p} />
  const first = popup(w)
  const view = render(el(first))
  return { ...view, popup: first, next: (x: string) => view.rerender(el(popup(x))) }
}

beforeEach(() => {
  Object.assign(auth, { isAuthenticated: true, isGuest: false, user: { id: 'u1' } })
  Object.assign(native, { nativeLanguage: 'uk', hasConfirmedLanguage: true, translates: true })
  explained.length = 0
  explainFails = false
  for (const f of Object.values(api)) f.mockReset()
  api.getReaderVocab.mockResolvedValue([])
  api.updateWord.mockResolvedValue(card('pond', { translation: 'ставок' }))
  for (const k of Object.keys(pending)) delete pending[k]
  localStorage.clear()
  backfill = null
})
afterEach(cleanup)

const saveButton = () => screen.queryByRole('button', { name: 'Save to vocabulary' })
async function tapSave() {
  fireEvent.click(saveButton()!)
  await settle()
  await settle()
}

describe('ReaderPopups vocabulary save', () => {
  it('aWordTapped_NothingSaved_SaveKeepsItWithItsSentenceBookLanguageAndTranslation', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    show('pond')
    await act(async () => { translation({ translatedText: 'ставок' }) })
    await settle()
    expect(api.saveWord).not.toHaveBeenCalled()
    await tapSave()
    expect(api.saveWord).toHaveBeenCalledTimes(1)
    expect(api.saveWord.mock.calls[0][0]).toMatchObject({
      word: 'pond', language: 'en', userBookId: 'book-1', sentence: 'By the pond.', bookTitle: 'Walden', nativeLanguage: 'uk', translation: 'ставок',
    })
    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(saveButton()).toBeNull()
  })

  it('aWordInAKnownChapter_SavedWithItsChapterKey', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    const asked: number[] = []
    show('pond', { bookId: 'book-1', chapterOf: (s) => { asked.push(s); return 'toc-3' } })
    await settle()
    await tapSave()
    expect(api.saveWord.mock.calls[0][0]).toMatchObject({ word: 'pond', chapterId: 'toc-3' })
    expect(asked).toEqual([0])
  })

  it('noChapterFromTheHost_SavedWithNoChapter', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    show('pond')
    await settle()
    await tapSave()
    expect(api.saveWord.mock.calls[0][0].chapterId).toBeNull()
  })

  it('aPhraseSelected_SavedWhole', async () => {
    api.saveWord.mockResolvedValue(saved('by the pond'))
    const frame = { kind: 'selection', text: 'by the pond', sentence: 'By the pond.', cfi: null, index: 0, rect: { x: 0, y: 0, w: 1, h: 1 } } as unknown as Popup
    render(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={frame} />)
    await settle()
    await tapSave()
    expect(api.saveWord.mock.calls[0][0]).toMatchObject({ word: 'by the pond', sentence: 'By the pond.' })
  })

  it('aSavedWordTappedAgain_SavedShown_NoSecondSave', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    const v = show('pond')
    await settle()
    await tapSave()
    v.next('Pond')
    await settle()
    expect(saveButton()).toBeNull()
    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(api.saveWord).toHaveBeenCalledTimes(1)
  })

  it('aWordAlreadyInTheVocabulary_SavedShown', async () => {
    api.getReaderVocab.mockResolvedValue([card('pond')])
    show('Pond')
    await settle()
    expect(saveButton()).toBeNull()
    expect(await screen.findByText('Saved')).toBeInTheDocument()
  })

  it('aLanguageSwitchedMidCard_ItsTranslationIsDisplayOnly', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    const v = show('pond')
    await settle()
    await tapSave()
    native.nativeLanguage = 'de'
    try {
      v.rerender(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={v.popup} />)
      await act(async () => { translation({ translatedText: 'Teich' }) })
      await settle()
      expect(api.updateWord).not.toHaveBeenCalled()
    } finally {
      native.nativeLanguage = 'uk'
    }
  })

  it('saveBeforeTheTranslation_TheTranslationFillsTheCardAfter', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    show('pond')
    await settle()
    await tapSave()
    await act(async () => { translation({ translatedText: 'ставок' }) })
    await settle()
    // TR-2: the translation fills the untranslated card, never replaces one.
    expect(api.updateWord).toHaveBeenCalledWith('id-pond', { translation: 'ставок', onlyIfEmpty: true })
  })

  it('theReadersWordsLoading_SaveOff_ThenOn', async () => {
    let land: (w: unknown[]) => void = () => {}
    api.getReaderVocab.mockReturnValue(new Promise((r) => { land = r }))
    show('pond')
    await settle()
    expect(saveButton()).toBeDisabled()
    await act(async () => { land([]) })
    await settle()
    expect(saveButton()).toBeEnabled()
  })

  it('aFailedLoad_SaveRetriesTheLoad_ThenSaves', async () => {
    api.getReaderVocab.mockRejectedValueOnce(new Error('503')).mockResolvedValue([])
    api.saveWord.mockImplementation(async (r: { word: string }) => saved(r.word))
    show('pond')
    await settle()
    await tapSave()
    expect(api.getReaderVocab).toHaveBeenCalledTimes(2)
    expect(api.saveWord).not.toHaveBeenCalled()
    await tapSave()
    expect(api.saveWord.mock.calls.map((c) => c[0].word)).toEqual(['pond'])
  })

  it('aFailedSave_Said_ASecondSaveRetries', async () => {
    api.saveWord.mockRejectedValueOnce(new Error('503')).mockImplementation(async (r: { word: string }) => saved(r.word))
    const view = show('pond')
    await settle()
    await tapSave()
    expect(await screen.findByText('Could not save. Try again.')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('alert'))
    // Another card, then this one again: the old error is gone.
    view.next('reed')
    view.next('pond')
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    await tapSave()
    expect(api.saveWord.mock.calls.map((c) => c[0].word)).toEqual(['pond', 'pond'])
  })

  it('noServerBook_NoSave', async () => {
    show('pond', {})
    await settle()
    expect(saveButton()).toBeNull()
  })

  it('noConfirmedLanguage_SaveOff_UntilTheReaderPicksOne', async () => {
    native.hasConfirmedLanguage = false
    api.saveWord.mockResolvedValue(saved('pond'))
    const v = show('pond')
    await settle()
    expect(saveButton()).toBeDisabled()
    native.hasConfirmedLanguage = true
    v.next('pond')
    await settle()
    await tapSave()
    expect(api.saveWord).toHaveBeenCalledTimes(1)
  })

  it('deleted_TheRestoreOffer_RestoreBringsItBack', async () => {
    api.saveWord.mockResolvedValue({ ...saved('pond'), outcome: 'deleted' })
    api.restoreWord.mockResolvedValue(card('pond'))
    show('pond')
    await settle()
    await tapSave()
    expect(screen.getByText('You deleted “pond” earlier.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await settle()
    expect(api.restoreWord).toHaveBeenCalledWith('id-pond')
  })

  it('removedOnThisCard_ThenSavedAgain_ComesBackWithNoQuestion', async () => {
    api.saveWord.mockResolvedValueOnce(saved('pond')).mockResolvedValue({ ...saved('pond'), outcome: 'deleted' })
    api.restoreWord.mockResolvedValue(card('pond'))
    show('pond')
    await settle()
    await tapSave()
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from vocabulary' }))
    await vi.waitFor(() => expect(saveButton()).toBeEnabled())
    await tapSave()
    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(api.restoreWord).toHaveBeenCalledWith('id-pond')
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
  })

  it('aGuestsThirdWord_TheNudge', async () => {
    Object.assign(auth, { isGuest: true })
    api.getReaderVocab.mockResolvedValue([card('a'), card('b')])
    api.saveWord.mockResolvedValue(saved('pond'))
    show('pond')
    await settle()
    await tapSave()
    expect(screen.getByText('3 words saved. Keep them — create a free account.')).toBeInTheDocument()
  })

  it('noSessionYet_TheThirdWordMintsIt', async () => {
    Object.assign(auth, { isAuthenticated: false })
    const v = show('one')
    await settle()
    await tapSave()
    v.next('two')
    await settle()
    await tapSave()
    expect(auth.ensureSession).not.toHaveBeenCalled()
    v.next('three')
    await settle()
    await tapSave()
    expect(auth.ensureSession).toHaveBeenCalledTimes(1)
    expect(api.saveWord).not.toHaveBeenCalled()
  })
})

describe('ReaderPopups card place', () => {
  it('aWideScreenWithAMouse_TheCardNextToTheWord_ElseAtTheBottom', async () => {
    const frame = { current: { getBoundingClientRect: () => ({ left: 100, top: 50 }) } } as never
    const view = render(<ReaderPopups above={0} anchored frame={frame} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={popup('pond')} />)
    await settle()
    expect(screen.getByRole('dialog')).toHaveClass('reader-card--anchored')
    // A highlight's editor too, when the page said where the highlight is.
    const editor = { item: { id: 'h1', text: 'pond', color: 'yellow' }, note: null, onRecolor: vi.fn(), onDraft: vi.fn(), onDelete: vi.fn() } as never
    view.rerender(<ReaderPopups above={0} anchored frame={frame} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} highlight={editor} popup={{ kind: 'highlight', id: 'h1', x: 0, rect: { x: 0, y: 0, w: 1, h: 1 } } as never} />)
    expect(screen.getByRole('dialog')).toHaveClass('reader-card--anchored')
    view.rerender(<ReaderPopups above={0} frame={frame} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} highlight={editor} popup={{ kind: 'highlight', id: 'h1', x: 0, rect: { x: 0, y: 0, w: 1, h: 1 } } as never} />)
    expect(screen.getByRole('dialog')).not.toHaveClass('reader-card--anchored')
    view.rerender(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={popup('pond')} />)
    expect(screen.getByRole('dialog')).not.toHaveClass('reader-card--anchored')
  })
})

describe('ReaderPopups with translation off (#2107)', () => {
  beforeEach(() => { native.translates = false })
  const translateButton = () => screen.queryByRole('button', { name: 'Translate' })

  it('aWordTapped_ExplainedAtOnceInTheBooksLanguage_NoTranslation', async () => {
    show('pond')
    await settle()
    expect(explained).toEqual([{ word: 'pond', targetLang: 'en' }])
    expect(screen.getByText('about pond')).toBeInTheDocument()
    expect(screen.queryByText('Translating...')).toBeNull()
  })

  it('translate_ThisWordOnly_TheExplanationStays_NoSecondRequest', async () => {
    const v = show('pond')
    await settle()
    fireEvent.click(translateButton()!)
    await act(async () => translation({ translatedText: 'ставок' }))
    expect(screen.getByText('ставок')).toBeInTheDocument()
    expect(screen.getByText('about pond')).toBeInTheDocument()
    expect(explained).toHaveLength(1)
    expect(translateButton()).toBeNull()
    v.next('hill')
    await settle()
    expect(translateButton()).not.toBeNull()
  })

  it('noLanguageChosen_SaveWorks_TranslateAsksForTheLanguageFirst', async () => {
    native.hasConfirmedLanguage = false
    show('pond')
    await settle()
    expect(saveButton()).toBeEnabled()
    fireEvent.click(translateButton()!)
    fireEvent.click(screen.getByRole('button', { name: /Deutsch/ }))
    expect(native.setNativeLanguage).toHaveBeenCalledWith('de')
  })

  it('save_KeepsTheExplanationForTheFlashcard', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    show('pond')
    await settle()
    await tapSave()
    expect(api.saveWord).toHaveBeenCalledWith(expect.objectContaining({ translation: null, definition: 'about pond' }))
  })

  it('aPhraseNotExplained_SaveAsksForTheExplanation', async () => {
    api.saveWord.mockResolvedValue(saved('still pond'))
    const phrase = { kind: 'selection', index: 0, text: 'still pond', sentence: 'By the still pond.', cfi: 'c', rect: null } as unknown as Popup
    render(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={phrase} />)
    await settle()
    expect(explained).toEqual([])
    await tapSave()
    expect(oneShot).toHaveBeenCalledWith(expect.objectContaining({ word: 'still pond', targetLang: 'en' }), expect.anything())
    expect(api.saveWord).toHaveBeenCalledWith(expect.objectContaining({ word: 'still pond', definition: 'about still pond' }))
  })

  it('theTranslationFailed_TheExplanationIsKept', async () => {
    api.saveWord.mockResolvedValue(saved('pond'))
    show('pond')
    await settle()
    fireEvent.click(translateButton()!)
    await act(async () => translation(null))
    await tapSave()
    expect(api.saveWord).toHaveBeenCalledWith(expect.objectContaining({ translation: null, definition: 'about pond' }))
  })

  it('noExplanation_TheWordIsSavedWithoutIt', async () => {
    explainFails = true
    oneShot.mockRejectedValueOnce(new Error('down'))
    api.saveWord.mockResolvedValue(saved('pond'))
    show('pond')
    await settle()
    await tapSave()
    expect(api.saveWord).toHaveBeenCalledWith(expect.objectContaining({ word: 'pond', definition: null }))
  })

  it('aFailedExplanation_Said_AndExplainTriesAgain', async () => {
    explainFails = true
    show('pond')
    await settle()
    expect(screen.getByText('Could not explain. Try again.')).toBeInTheDocument()
    explainFails = false
    fireEvent.click(screen.getByRole('button', { name: 'Explain in context' }))
    await settle()
    expect(screen.getByText('about pond')).toBeInTheDocument()
  })
})

describe('ReaderPopups says what happened (#2109)', () => {
  const onClose = vi.fn()
  const copy = async (writeText: () => Promise<void>) => {
    onClose.mockClear()
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
    render(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={onClose} popup={popup('pond')} />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Copy selected text' }))
    await settle()
    vi.unstubAllGlobals()
  }

  it('copy_SaysCopied_OnlyWhenItIs', async () => {
    await copy(async () => {})
    expect(screen.getByText('Copied')).toBeInTheDocument()
    // The icon says it first, then the card goes.
    expect(screen.getByRole('button', { name: 'Copy selected text' })).toHaveTextContent('check')
    expect(onClose).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    cleanup()
    await copy(async () => { throw new Error('refused') })
    expect(screen.queryByText('Copied')).toBeNull()
    expect(screen.getByText('Could not copy.')).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 800))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('copyThenAnotherButton_TheCardStays', async () => {
    await copy(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Explain in context' }))
    await new Promise((r) => setTimeout(r, 800))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('save_SaysSaving_UntilTheServerAnswers', async () => {
    let answer: (v: unknown) => void = () => {}
    api.saveWord.mockReturnValue(new Promise((r) => { answer = r }))
    show('pond')
    await settle()
    await tapSave()
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    await act(async () => answer(saved('pond')))
    expect(await screen.findByText('Saved')).toBeInTheDocument()
  })
})

describe('ReaderPopups card keys', () => {
  it('escapeWithThePickerOpen_ClosesThePickerOnly_ThenTheCard', async () => {
    const onClose = vi.fn()
    render(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={onClose} popup={popup('pond')} />)
    await settle()
    expect(screen.queryByPlaceholderText('Search language...')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    const host = vi.fn()
    window.addEventListener('keydown', host)
    try {
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.queryByPlaceholderText('Search language...')).toBeNull()
      expect(onClose).not.toHaveBeenCalled()
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(1)
      // The card owns Escape: the host's keydown never sees it.
      expect(host).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', host)
    }
  })
})

describe('ReaderPopups saved-word marks (#1271)', () => {
  const mount = (onMarks: (w: unknown) => void) =>
    render(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={null} onMarks={onMarks} />)

  it('theReadersWords_ReadOnce_SentWithStageAndTranslation_ThenASavedWord', async () => {
    api.getReaderVocab.mockResolvedValue([card('pond', { stage: 3, translation: 'ставок' }), card('reed', { stage: 1 })])
    const onMarks = vi.fn()
    const view = mount(onMarks)
    await settle()
    expect(api.getReaderVocab).toHaveBeenCalledTimes(1)
    expect(onMarks).toHaveBeenLastCalledWith([{ word: 'pond', stage: 3, gloss: 'ставок' }, { word: 'reed', stage: 1, gloss: null }])
    // A word saved: kept in memory and marked, no second read.
    api.saveWord.mockResolvedValue(saved('heron'))
    view.rerender(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={popup('heron')} onMarks={onMarks} />)
    await settle()
    await tapSave()
    // Its line in the book draws only when its card is gone, back in the word.
    expect(onMarks.mock.lastCall![0]).not.toContainEqual(expect.objectContaining({ word: 'heron' }))
    view.rerender(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={null} onMarks={onMarks} />)
    await vi.waitFor(() => expect(onMarks.mock.lastCall![0]).toContainEqual({ word: 'heron', stage: 0, gloss: null }))
    expect(api.getReaderVocab).toHaveBeenCalledTimes(1)
    // Opened again and removed: its line goes at once, with the card open.
    view.rerender(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={popup('heron')} onMarks={onMarks} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from vocabulary' }))
    await vi.waitFor(() => expect(onMarks.mock.lastCall![0]).not.toContainEqual(expect.objectContaining({ word: 'heron' })))
  })

  it('missingTranslations_BackfilledOnce_ThenMarkedWithThem', async () => {
    api.getReaderVocab.mockResolvedValue([card('reed', { stage: 1 })])
    backfill = (a) => ({ translatedText: `uk:${a[0]}` })
    // The card had none: onlyIfEmpty writes ours, and the answer carries it.
    api.updateWord.mockImplementation(async (id: string, d: { translation: string }) => card('reed', { id, stage: 1, translation: d.translation }))
    const onMarks = vi.fn()
    mount(onMarks)
    await settle()
    await settle()
    expect(onMarks).toHaveBeenLastCalledWith([{ word: 'reed', stage: 1, gloss: 'uk:reed' }])
    expect(api.updateWord).toHaveBeenCalledWith('id-reed', { translation: 'uk:reed', onlyIfEmpty: true })
  })

  it('onlyTheBooksLanguage_MarkedAndBackfilled_AnotherLanguagesCardNeverWritten', async () => {
    api.getReaderVocab.mockResolvedValue([card('reed', { language: 'en-GB' }), card('hund', { language: 'de' }), card('pond', { stage: 2 })])
    const asked = vi.fn((a: unknown[]) => ({ translatedText: `uk:${a[0]}` }))
    backfill = asked
    const onMarks = vi.fn()
    mount(onMarks)
    await settle()
    await settle()
    expect(onMarks.mock.lastCall![0].map((w: { word: string }) => w.word)).toEqual(['reed', 'pond'])
    expect(asked.mock.calls.map((c) => (c[0] as unknown[])[0])).toEqual(['reed', 'pond'])
    expect(api.updateWord.mock.calls.map((c) => c[0])).toEqual(['id-reed', 'id-pond'])
  })

  it('signedInAfterMount_TheLoadedWordsBackfilledOnce', async () => {
    Object.assign(auth, { isAuthenticated: false })
    api.getReaderVocab.mockResolvedValue([card('reed', { language: 'en' })])
    const asked = vi.fn((a: unknown[]) => ({ translatedText: `uk:${a[0]}` }))
    backfill = asked
    const el = () => <ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={null} onMarks={vi.fn()} />
    const view = render(el())
    await settle()
    Object.assign(auth, { isAuthenticated: true })
    view.rerender(el())
    await settle()
    await settle()
    view.rerender(el())
    await settle()
    expect(asked).toHaveBeenCalledTimes(1)
    expect(api.updateWord).toHaveBeenCalledTimes(1)
  })

  it('aWriteAnswered429_TheBackfillStops', async () => {
    api.getReaderVocab.mockResolvedValue([card('reed'), card('pond')])
    api.updateWord.mockRejectedValue(Object.assign(new Error('slow down'), { status: 429 }))
    const asked = vi.fn((a: unknown[]) => ({ translatedText: `uk:${a[0]}` }))
    backfill = asked
    mount(vi.fn())
    await settle()
    await settle()
    expect(asked).toHaveBeenCalledTimes(1)
    expect(api.updateWord).toHaveBeenCalledTimes(1)
  })

  it('aWordSavedDuringTheOpen_NotBackfilled_OnlyTheLoadedOnesAre', async () => {
    api.getReaderVocab.mockResolvedValue([])
    const asked = vi.fn((a: unknown[]) => ({ translatedText: `uk:${a[0]}` }))
    backfill = asked
    api.saveWord.mockResolvedValue(saved('heron'))
    const view = mount(vi.fn())
    await settle()
    view.rerender(<ReaderPopups above={0} bookLanguage="en" bookTitle="Walden" bookId="book-1" onClose={() => {}} popup={popup('heron')} onMarks={vi.fn()} />)
    await settle()
    await tapSave()
    expect(api.saveWord).toHaveBeenCalledTimes(1)
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('ReaderPopups: a save that sent nothing (#1271 review)', () => {
  it('theIdentityChangedWhileTheFlushRan_NothingSent_TheWordStillSavedOnce', async () => {
    api.getReaderVocab.mockResolvedValue([])
    pending.q1 = { id: 'q1', word: 'heron', language: 'en', createdAt: 1 } as never
    let flushed!: (v: unknown) => void
    api.saveWord.mockReturnValueOnce(new Promise((r) => { flushed = r })).mockResolvedValue(saved('pond'))
    const view = show('pond')
    await settle()
    // The save waits on the flush; another identity signs in meanwhile.
    fireEvent.click(saveButton()!)
    await settle()
    Object.assign(auth, { user: { id: 'u2' } })
    view.next('pond')
    flushed(saved('heron'))
    await settle()
    await vi.waitFor(() => expect(saveButton()).toBeEnabled())
    await tapSave()
    // The tap under the old identity sent nothing, and did not spend the word: it is saved once, for the new one.
    expect(api.saveWord.mock.calls.map((c) => (c[0] as { word: string }).word)).toEqual(['heron', 'pond'])
  })
})
