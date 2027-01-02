import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReaderCard, type TextCard } from './ReaderCard'

// The tick moves only when the save happened in front of the reader.

vi.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
afterEach(cleanup)

const save = (over: Partial<NonNullable<TextCard['save']>>) => ({ saved: false, busy: false, saving: false, onSave: () => {}, ...over })
const card = (text: string, s: TextCard['save']) => (
  <ReaderCard text={text} above={0} onClose={() => {}} card={{ kind: 'text', text: {
    tapped: false, translation: null, explain: null, onCopy: () => {}, save: s,
    language: { native: 'uk', book: 'de', confirmed: true, onChange: () => {} },
  } }} />
)
const button = () => document.querySelector('.reader-card__save')!
const tick = () => button().classList.contains('reader-card__save--now')

describe('the tick of a saved word', () => {
  it('savedInThisCard_Moves', async () => {
    const view = render(card('Teich', save({})))
    view.rerender(card('Teich', save({ saving: true, busy: true })))
    const turning = button()
    expect(turning).toHaveClass('reader-card__save--saving')
    view.rerender(card('Teich', save({ saved: true })))
    expect(tick()).toBe(false)
    await vi.waitFor(() => expect(tick()).toBe(true))
    // One element from the plus to the tick, so the icon changes and never jumps.
    expect(button()).toBe(turning)
  })

  it('savedBefore_Still', () => {
    render(card('Teich', save({ saved: true })))
    expect(tick()).toBe(false)
  })

  it('theNextSelectionInTheSameCard_SavedBefore_Still', () => {
    const view = render(card('Teich', save({ saving: true, busy: true })))
    view.rerender(card('Wald', save({ saved: true })))
    expect(tick()).toBe(false)
  })
})
