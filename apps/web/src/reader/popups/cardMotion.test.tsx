import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderCard } from './ReaderCard'

// The card grows out of the word and goes back into it, whatever closes it (the `motion` skill, "Word card").

vi.mock('../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

interface Played { el: HTMLElement; frames: Keyframe[]; options: KeyframeAnimationOptions; animation: { currentTime: number; playState: string; onfinish: (() => void) | null; cancel: () => void } }
let played: Played[] = []
const leaving = () => document.querySelectorAll('.reader-card--leaving')
const gone = { current: false }
const card = (text: string) => (
  <ReaderCard key={text} text={text} above={0} word={{ x: 100, y: 200, w: 40, h: 20 }} wordGone={gone} onClose={() => {}}
    card={{ kind: 'friend', friend: { name: 'Ada', note: null } }} />
)

describe('the card and its word', () => {
  beforeEach(() => {
    played = []
    gone.current = false
    Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
      const animation = { currentTime: 0, playState: 'running', onfinish: null, cancel: () => {} }
      played.push({ el: this, frames, options, animation })
      return animation
    } as never
  })
  afterEach(() => { cleanup(); leaving().forEach((c) => c.remove()); delete (Element.prototype as never as { animate?: unknown }).animate; vi.unstubAllGlobals() })

  it('closed_ACopyGoesBackTheSameWay_ThenItIsGone', () => {
    const view = render(card('Teich'))
    played[0].animation.playState = 'finished'
    view.rerender(<></>)
    const [open, close] = played
    expect(close.frames).toEqual(open.frames)
    expect(close.options).toMatchObject({ duration: open.options.duration, direction: 'reverse' })
    expect(close.animation.currentTime).toBe(0)
    // Nobody reads the copy, and taps go to the book.
    expect(close.el.getAttribute('role')).toBeNull()
    expect(close.el.getAttribute('aria-hidden')).toBe('true')
    close.animation.onfinish!()
    expect(leaving()).toHaveLength(0)
  })

  it('closedWhileItOpens_GoesBackFromTheShapeOnTheScreen', () => {
    const view = render(card('Teich'))
    played[0].animation.currentTime = 60
    view.rerender(<></>)
    expect(played[1].animation.currentTime).toBe(180)
  })

  it('theWordLeftItsPlace_TheCardOnlyFades', () => {
    const view = render(card('Teich'))
    gone.current = true
    view.rerender(<></>)
    expect(played[1].frames).toEqual([{ opacity: 1 }, { opacity: 0 }])
  })

  it('anotherWord_TheOldCardGoesAtOnce', () => {
    const view = render(card('Teich'))
    view.rerender(card('Wald'))
    expect(leaving()).toHaveLength(0)
    expect(document.querySelectorAll('.reader-card')).toHaveLength(1)
  })

  it('reducedMotion_NoMotion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const view = render(card('Teich'))
    view.rerender(<></>)
    expect(played).toHaveLength(0)
    expect(leaving()).toHaveLength(0)
  })
})
