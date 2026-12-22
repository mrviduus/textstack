import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderCard, type TextCard } from './ReaderCard'

// #2041: the card of a word closes by itself, unless the reader uses it.

vi.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

const onClose = vi.fn()
const pond: TextCard = {
  tapped: true,
  translation: { text: 'pond', loading: false, failed: false }, explain: null, onCopy: () => {},
  language: { native: 'uk', book: 'de', confirmed: true, onChange: () => {} },
}
const card = (text: string, over: Partial<TextCard> = {}) => <ReaderCard text={text} above={0} onClose={onClose} card={{ kind: 'text', text: { ...pond, ...over } }} />
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

describe('the card closes by itself', () => {
  beforeEach(() => { vi.useFakeTimers(); onClose.mockClear() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('aWord_ClosesThreeSecondsAfterItsTranslationShows', () => {
    const view = render(card('Teich', { translation: { text: null, loading: true, failed: false } }))
    wait(10_000)
    expect(onClose).not.toHaveBeenCalled()
    view.rerender(card('Teich'))
    wait(2900)
    expect(onClose).not.toHaveBeenCalled()
    wait(200)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('theReaderTouchesTheCard_ItStays_TheNextWordClosesAgain', () => {
    const view = render(card('Teich'))
    fireEvent.pointerDown(screen.getByRole('dialog'))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
    view.rerender(card('Wald'))
    wait(3100)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('anotherWordTapped_TheTimeStartsAgain', () => {
    const view = render(card('Teich'))
    wait(2000)
    view.rerender(card('Wald'))
    wait(2000)
    expect(onClose).not.toHaveBeenCalled()
  })

  it.each([
    ['a selection', 'Teich', { tapped: false }],
    ['an explanation', 'Teich', { explain: { text: 'A small lake', loading: false, error: null } }],
    ['speech', 'Teich', { speakState: 'playing' as const }],
    ['a language to choose', 'Teich', { language: { ...pond.language, confirmed: false } }],
  ])('%s_TheCardStays', (_name, text, over) => {
    render(card(text, over))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('aHighlightWithItsNote_TheCardStays', () => {
    render(<ReaderCard text="Teich" above={0} onClose={onClose} card={{ kind: 'highlight', highlight: { color: 'green', note: null, onRecolor: () => {}, onDraft: () => {}, onDelete: () => {} } }} />)
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
  })
})
