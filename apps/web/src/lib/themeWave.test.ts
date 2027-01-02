import { afterEach, describe, expect, it, vi } from 'vitest'
import { themeWave } from './themeWave'

const doc = document as { startViewTransition?: unknown }
const button = document.createElement('button')

describe('themeWave', () => {
  it('aSecondTap_BeforeTheFirstChangeRan_TheLastTapWins', () => {
    let late = () => {}
    let end = () => {}
    doc.startViewTransition = (change: () => void) => {
      late = change
      return { ready: new Promise(() => {}), finished: new Promise<void>((r) => { end = r }), skipTransition: () => {} }
    }
    let theme = 'dark'
    themeWave(button, () => { theme = 'light' })
    themeWave(button, () => { theme = 'dark' })
    late()
    expect(theme).toBe('dark')
    end()
  })

  afterEach(() => {
    delete doc.startViewTransition
    vi.unstubAllGlobals()
  })

  it('noViewTransitions_TheThemeChangesAtOnce', () => {
    const change = vi.fn()
    themeWave(button, change)
    expect(change).toHaveBeenCalledTimes(1)
  })

  it('reducedMotion_TheThemeChangesAtOnce', () => {
    doc.startViewTransition = vi.fn()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const change = vi.fn()
    themeWave(button, change)
    expect(change).toHaveBeenCalledTimes(1)
    expect(doc.startViewTransition).not.toHaveBeenCalled()
  })

  it('aSecondTapInTheMiddle_EndsTheWave_AndChangesAtOnce', async () => {
    let end = () => {}
    const skipTransition = vi.fn(() => end())
    const start = vi.fn((change: () => void) => {
      change()
      return { ready: new Promise(() => {}), finished: new Promise<void>((r) => { end = r }), skipTransition }
    })
    doc.startViewTransition = start
    const [first, second, third] = [vi.fn(), vi.fn(), vi.fn()]
    themeWave(button, first)
    themeWave(button, second)
    expect(skipTransition).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    await Promise.resolve()
    themeWave(button, third)
    expect(start).toHaveBeenCalledTimes(2)
    end()
  })
})
