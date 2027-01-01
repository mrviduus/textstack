import { cleanup, render, screen } from '@testing-library/react'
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
const tick = () => screen.getByText('check').classList.contains('reader-card__tick')

describe('the tick of a saved word', () => {
  it('savedInThisCard_Moves', () => {
    const view = render(card('Teich', save({})))
    view.rerender(card('Teich', save({ saving: true, busy: true })))
    expect(screen.queryByText('check')).toBeNull()
    view.rerender(card('Teich', save({ saved: true })))
    expect(tick()).toBe(true)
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
