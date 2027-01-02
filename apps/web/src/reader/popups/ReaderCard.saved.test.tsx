import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderCard, type TextCard } from './ReaderCard'

// Save is the last step: the card shows the tick, then closes by itself. No extra click.

vi.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

const onClose = vi.fn()
const before = { saved: false, busy: false, saving: false, onSave: () => {} }
const during = { ...before, saving: true, busy: true }
const after = { ...before, saved: true, onRemove: () => {} }
const card = (save: TextCard['save'], over: Partial<TextCard> = {}, text = 'Teich', away = false) => (
  <ReaderCard text={text} above={0} away={away} onClose={onClose} card={{ kind: 'text', text: {
    tapped: false, translation: { text: 'pond', loading: false, failed: false }, explain: null, onCopy: () => {}, save,
    language: { native: 'uk', book: 'de', confirmed: true, onChange: () => {} }, ...over,
  } }} />
)
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const root = () => screen.getByRole('dialog')

describe('the card after a save', () => {
  beforeEach(() => { vi.useFakeTimers(); onClose.mockClear() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('saved_ShowsTheTick_LeavesAndCloses_Once', () => {
    const view = render(card(before))
    fireEvent.pointerDown(root()) // the tap on Save itself does not hold the card
    view.rerender(card(during))
    view.rerender(card(after))
    // A fast answer: the ring turns on for its time, then the tick.
    wait(590)
    expect(screen.queryByText('reader.wordPopup.savedStatus')).toBeNull()
    wait(20)
    expect(screen.getByText('reader.wordPopup.savedStatus')).toBeTruthy()
    wait(1380)
    expect(root().className).not.toContain('leaving')
    wait(30)
    expect(root().className).toContain('reader-card--leaving')
    expect(onClose).not.toHaveBeenCalled()
    wait(300)
    expect(onClose).toHaveBeenCalledTimes(1)
    wait(20_000)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('theSaveFails_TheCardStays', () => {
    const view = render(card(during))
    view.rerender(card(before))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('aWordSavedBefore_TheCardStays', () => {
    render(card(after))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('theReaderTouchesTheCardAfterTheSave_ItStays_ASecondSaveClosesIt', () => {
    const view = render(card(during))
    view.rerender(card(after))
    wait(600)
    wait(1450)
    fireEvent.pointerDown(root())
    expect(root().className).not.toContain('leaving')
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
    view.rerender(card(before)) // Remove
    view.rerender(card(during))
    view.rerender(card(after))
    wait(600)
    wait(1750)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('speechPlays_TheCardWaitsForItsEnd', () => {
    const view = render(card(during))
    view.rerender(card(after, { speakState: 'playing' }))
    wait(5000)
    expect(onClose).not.toHaveBeenCalled()
    view.rerender(card(after, { speakState: 'idle' }))
    wait(1750)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('theReaderDragsAHandle_TheCardWaits', () => {
    const view = render(card(during))
    view.rerender(card(after, {}, 'Teich', true))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
    view.rerender(card(after))
    wait(1750)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('anExplanationStillComes_TheCardStaysToBeRead', () => {
    const view = render(card(during))
    view.rerender(card(after, { explain: { text: 'A small', loading: true, error: null } }))
    view.rerender(card(after, { explain: { text: 'A small lake', loading: false, error: null } }))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('anotherSelectionComesFirst_TheNewCardIsNotClosed', () => {
    const view = render(card(during))
    view.rerender(card(after))
    wait(1000)
    view.rerender(card(before, {}, 'Wald'))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('a change of mind after a save', () => {
  it('removeShowsWithTheTick_ATapRemovesAndTheCardStays', () => {
    vi.useFakeTimers()
    onClose.mockClear()
    const onRemove = vi.fn()
    const view = render(card(during))
    view.rerender(card({ ...after, onRemove }))
    wait(610)
    const remove = screen.getByRole('button', { name: 'reader.card.remove' })
    fireEvent.pointerDown(remove)
    fireEvent.click(remove)
    expect(onRemove).toHaveBeenCalledTimes(1)
    view.rerender(card(before))
    wait(20_000)
    expect(onClose).not.toHaveBeenCalled()
    cleanup()
    vi.useRealTimers()
  })
})
