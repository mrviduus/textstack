import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Popup } from '../../../../../packages/reader/src/wordPopup.mjs'
import type { TextCard } from './ReaderCard'
import { ReaderPopups } from './ReaderPopups'

// #1269 review: what the card is rendered with, render by render (the first frame of a new word included).

const renders: { text: string; translation: TextCard['translation'] }[] = []
vi.mock('./ReaderCard', () => ({
  ReaderCard: (p: { text: string; card: { kind: string; text: TextCard } }) => {
    renders.push({ text: p.text, translation: p.card.text.translation })
    return null
  },
}))
const answers: Record<string, (v: unknown) => void> = {}
vi.mock('../../api/translation', () => ({
  translate: (text: string) => new Promise((r) => { answers[text] = r }),
}))

afterEach(cleanup)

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
})
