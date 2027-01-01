import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Popup } from '../../../../../packages/reader/src/wordPopup.mjs'
import type { TextCard } from './ReaderCard'
import { ReaderPopups } from './ReaderPopups'

// #1269 review: what the card is rendered with, render by render (the first frame of a new word included).

const renders: { text: string; translation: TextCard['translation'] }[] = []
let card: TextCard | null = null
/** How many cards opened: a new one plays its entrance. */
const opened = vi.fn()
vi.mock('./ReaderCard', () => ({
  ReaderCard: (p: { text: string; card: { kind: string; text: TextCard } }) => {
    useEffect(() => { opened(p.text) }, [])
    card = p.card.text
    renders.push({ text: p.text, translation: p.card.text.translation })
    return null
  },
}))
const answers: Record<string, (v: unknown) => void> = {}
const translated = vi.fn()
vi.mock('../../api/translation', () => ({
  translate: (text: string) => { translated(text); return new Promise((r) => { answers[text] = r }) },
}))
const explained = vi.fn()
let contexts: string[] = []
let fails = false
vi.mock('../../lib/sse', async (original) => ({
  ...(await original<typeof import('../../lib/sse')>()),
  postSse: async (_: string, body: { word: string; sentence: string }, on: (e: { event: string; data: string }) => void) => {
    explained(body.word)
    contexts.push(body.sentence)
    if (fails) throw new Error('503')
    on({ event: 'delta', data: `about ${body.word}` })
    on({ event: 'done', data: '{}' })
  },
}))
vi.mock('../../lib/offlineDb', async (original) => ({
  ...(await original<typeof import('../../lib/offlineDb')>()),
  getCachedExplain: async () => null, cacheExplain: async () => {},
}))
let translates = true
vi.mock('../../context/NativeLanguageContext', async (original) => {
  const real = await original<typeof import('../../context/NativeLanguageContext')>()
  return { ...real, useNativeLanguage: () => ({ ...real.useNativeLanguage(), translates }) }
})

afterEach(() => { cleanup(); vi.clearAllMocks(); card = null; translates = true; contexts = []; fails = false })

const word = (w: string): Popup => ({ kind: 'word', index: 0, word: w, sentence: `The ${w}.`, cfi: null, rect: { x: 400, y: 100, w: 30, h: 10 } })

describe('ReaderPopups card', () => {
  it('aNewWord_NeverRenderedWithThePreviousWordsTranslation', async () => {
    const props = { above: 0, bookLanguage: 'de', onClose: () => {} }
    const view = render(<ReaderPopups {...props} popup={word('Teich')} />)
    await act(async () => { answers.Teich({ translatedText: 'pond' }) })
    expect(renders[renders.length - 1]).toEqual({ text: 'Teich', translation: { text: 'pond', loading: false, failed: false } })
    const from = renders.length
    view.rerender(<ReaderPopups {...props} popup={word('Wald')} />)
    const wald = renders.slice(from).filter((r) => r.text === 'Wald')
    expect(wald.length).toBeGreaterThan(0)
    // From its first frame: loading, never "pond".
    expect(wald.every((r) => r.translation?.text === null && r.translation.loading)).toBe(true)
  })

  it('anotherWord_ANewCard_TheSameWordAgainIsNot', () => {
    const view = render(<ReaderPopups {...props} popup={word('Teich')} />)
    view.rerender(<ReaderPopups {...props} popup={word('Teich')} />)
    expect(opened.mock.calls).toEqual([['Teich']])
    view.rerender(<ReaderPopups {...props} popup={word('Wald')} />)
    expect(opened.mock.calls).toEqual([['Teich'], ['Wald']])
  })

  it('aDoubleClickOnASavedWord_OneCard', () => {
    const view = render(<ReaderPopups {...props} popup={word('Teich')} />)
    view.rerender(<ReaderPopups {...props} popup={passage({ text: 'Teich' })} />)
    view.rerender(<ReaderPopups {...props} popup={passage({ text: 'Teich und' })} />)
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('aSelectionWhoseHandleMoves_KeepsItsCard', () => {
    const view = render(<ReaderPopups {...props} popup={passage()} />)
    view.rerender(<ReaderPopups {...props} popup={{ ...passage(), changing: true } as Popup} />)
    view.rerender(<ReaderPopups {...props} popup={passage({ text: 'im Wald und', cfi: 'epubcfi(/6/6!/4/2,/1:0,/1:11)' })} />)
    expect(opened).toHaveBeenCalledTimes(1)
  })

  // #2126: what a card is about is a place in the book; where that place is on the screen is only where the card goes.
  const passage = (over: Partial<Extract<Popup, { kind: 'selection' }>> = {}): Popup => ({
    kind: 'selection', index: 2, text: 'im Wald', cfi: 'epubcfi(/6/6!/4/2,/1:0,/1:7)', sentence: 'Er war im Wald.', tooLong: false,
    rect: { x: 40, y: 300, w: 90, h: 20 }, ...over,
  })
  const props = { above: 0, bookLanguage: 'de', onClose: () => {} }
  const explain = async () => { await act(async () => { card!.onExplain!() }) }

  it('theSameSelectionSomewhereElseOnTheScreen_ItsExplanationAndTranslationStay_NothingAskedAgain', async () => {
    const view = render(<ReaderPopups {...props} popup={passage()} />)
    await act(async () => { answers['im Wald']({ translatedText: 'in the woods' }) })
    await explain()
    await waitFor(() => expect(card!.explain!.text).toBe('about im Wald'))
    // Three small scrolls, a resize: the page sends the selection again with a new box each time.
    for (const y of [280, 260, 240]) view.rerender(<ReaderPopups {...props} popup={passage({ rect: { x: 40, y, w: 90, h: 20 } })} />)
    await act(async () => {})
    expect(card!.explain!.text).toBe('about im Wald')
    expect(card!.translation).toEqual({ text: 'in the woods', loading: false, failed: false })
    expect(translated).toHaveBeenCalledTimes(1)
    expect(explained).toHaveBeenCalledTimes(1)
  })

  it('theSameWordsInAnotherPlace_AnotherCard_NoExplanationYet', async () => {
    const view = render(<ReaderPopups {...props} popup={passage()} />)
    await explain()
    await waitFor(() => expect(card!.explain!.text).toBe('about im Wald'))
    view.rerender(<ReaderPopups {...props} popup={passage({ cfi: 'epubcfi(/6/6!/4/8,/1:0,/1:7)' })} />)
    expect(card!.explain!.text).toBeNull()
    await act(async () => {})
    expect(card!.explain!.text).toBeNull()
    expect(translated).toHaveBeenCalledTimes(2)
  })

  it('aWordTappedAgain_AskedAgain_AFailedTranslationIsRetried', async () => {
    const view = render(<ReaderPopups {...props} popup={word('Teich')} />)
    await act(async () => { answers.Teich(null) })
    expect(card!.translation!.failed).toBe(true)
    view.rerender(<ReaderPopups {...props} popup={word('Teich')} />)
    expect(card!.translation!.loading).toBe(true)
    await act(async () => { answers.Teich({ translatedText: 'pond' }) })
    expect(card!.translation!.text).toBe('pond')
  })

  it('aCardClosedAndOpenedAgainOnTheSameWords_StartsFresh', async () => {
    const view = render(<ReaderPopups {...props} popup={passage()} />)
    await explain()
    await waitFor(() => expect(card!.explain!.text).toBe('about im Wald'))
    view.rerender(<ReaderPopups {...props} popup={null} />)
    view.rerender(<ReaderPopups {...props} popup={passage()} />)
    await act(async () => {})
    expect(card!.explain!.text).toBeNull()
  })

  // #2128: a long press is the way to a new word, so it gives what a tap gave.
  it('aWordSelected_TranslationOff_ExplainedAtOnce_APassageAndAPdfsWordAreNot', async () => {
    translates = false
    const view = render(<ReaderPopups {...props} popup={passage({ text: 'Wald' })} />)
    await waitFor(() => expect(card!.explain!.text).toBe('about Wald'))
    view.rerender(<ReaderPopups {...props} popup={passage()} />)
    view.rerender(<ReaderPopups {...props} popup={passage({ text: 'Wald', cfi: null })} />)
    await act(async () => {})
    expect(explained).toHaveBeenCalledTimes(1)
  })

  // #2129: a passage over 100 characters was explained by its first word only.
  it.each([100, 101, 500])('aPassageOf%iCharacters_ExplainedWhole', async (length) => {
    const text = 'Wald '.repeat(100).slice(0, length - 1) + 'x'
    render(<ReaderPopups {...props} popup={passage({ text })} />)
    await explain()
    expect(explained).toHaveBeenCalledTimes(1)
    expect(explained).toHaveBeenCalledWith(text)
    expect(contexts).toEqual([length > 100 ? text : 'Er war im Wald.'])
  })

  it('aPassageThatFails_SaidSo_NothingElseAsked_TheReaderCanAskAgain', async () => {
    fails = true
    const text = 'Wald '.repeat(40).trim()
    render(<ReaderPopups {...props} popup={passage({ text })} />)
    await explain()
    await waitFor(() => expect(card!.explain!.error).toBeTruthy())
    expect(card!.explain!.text).toBeNull()
    fails = false
    await explain()
    await waitFor(() => expect(card!.explain!.text).toBe(`about ${text}`))
    expect(explained.mock.calls).toEqual([[text], [text]])
  })

  it('aLongSavedPhraseTapped_ExplainedWhole', async () => {
    translates = false
    const phrase = 'Wald '.repeat(25).trim()
    render(<ReaderPopups {...props} popup={word(phrase)} />)
    await waitFor(() => expect(explained).toHaveBeenCalledWith(phrase))
  })
})
