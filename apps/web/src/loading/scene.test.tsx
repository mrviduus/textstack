import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { OpenState } from '../reader/ReaderHost'
import { appReady, finishScene, MARK, showScene, stopScene, TURN_MS } from './scene'
import { useOpeningScene } from './useOpeningScene'

const scene = () => document.querySelector('.loading-scene')
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

function Book({ state, percent = null }: { state: OpenState; percent?: number | null }) {
  useOpeningScene(state, 'Opening Dune…', percent)
  return null
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  Element.prototype.animate = vi.fn() as never
})
afterEach(() => {
  stopScene()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (Element.prototype as Partial<Element>).animate
})

describe('the loading scene', () => {
  it('has the shapes of the approved mark', () => {
    const shapes = (svg: string) => [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('circle, ellipse')]
      .map((el) => ['r', 'rx', 'ry', 'cx', 'cy', 'transform', 'stroke-width', 'opacity'].map((n) => el.getAttribute(n)))
    const master = shapes(readFileSync(resolve(__dirname, '../../../../tools/brand/odyssey.svg'), 'utf8'))
    expect(shapes(MARK.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))).toEqual(master.slice(0, 4))
  })

  it('a fast book shows no scene, a slow one shows its title and the percent', () => {
    const fast = render(<Book state="opening" />)
    wait(299)
    fast.rerender(<Book state="open" />)
    wait(1000)
    expect(scene()).toBeNull()
    fast.unmount()

    const slow = render(<Book state="opening" />)
    wait(300)
    slow.rerender(<Book state="opening" percent={42} />)
    expect(scene()).toHaveTextContent('Opening Dune… 42%')
    wait(2000)
    slow.rerender(<Book state="open" />)
    expect(scene()).not.toBeNull()
    wait(700)
    expect(scene()).toBeNull()
  })

  it('an open that fails, and a reader who leaves, end the scene at once', () => {
    const view = render(<Book state="opening" />)
    wait(300)
    view.rerender(<Book state="failed" />)
    expect(scene()).toBeNull()
    view.rerender(<Book state="opening" />)
    wait(300)
    expect(scene()).not.toBeNull()
    view.unmount()
    expect(scene()).toBeNull()
  })

  it('the first start makes one whole turn, and a tap skips it', () => {
    showScene({ splash: true, wholeTurn: true })
    wait(200)
    appReady()
    wait(TURN_MS - 300)
    expect(scene()).not.toBeNull()
    wait(100 + 50 + 700)
    expect(scene()).toBeNull()

    showScene({ splash: true, wholeTurn: true })
    wait(200)
    appReady()
    scene()!.dispatchEvent(new MouseEvent('click'))
    wait(50 + 150)
    expect(scene()).toBeNull()
  })

  it('the copy of the system icon is gone before the content appears', () => {
    showScene({ splash: true })
    wait(1000)
    appReady()
    expect(scene()).not.toBeNull()
    expect(document.querySelector('.loading-scene__splash')).toBeNull()
  })

  it('a book takes the scene of the start, and the start does not end it', () => {
    showScene({ splash: true })
    const start = scene()
    const view = render(<Book state="opening" />)
    expect(scene()).toBe(start)
    appReady()
    wait(1000)
    expect(document.querySelectorAll('.loading-scene')).toHaveLength(1)
    view.rerender(<Book state="open" />)
    wait(700)
    expect(scene()).toBeNull()
  })

  it('a book that takes a start that already waits for its end is not ended by it', () => {
    showScene({ splash: true, wholeTurn: true })
    appReady()
    render(<Book state="opening" />)
    wait(3000)
    expect(scene()).not.toBeNull()
  })

  it('a fast book during the finish of another scene shows none of its own', () => {
    showScene({})
    wait(1000)
    finishScene()
    const view = render(<Book state="opening" />)
    wait(100)
    view.rerender(<Book state="open" />)
    wait(700)
    expect(scene()).toBeNull()
  })

  it('a tap ends the finish', () => {
    showScene({})
    wait(1000)
    finishScene()
    scene()!.dispatchEvent(new MouseEvent('click'))
    expect(scene()).toBeNull()
  })

  it('with reduced motion nothing moves and the scene ends at once', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    showScene({ wholeTurn: true })
    expect(Element.prototype.animate).not.toHaveBeenCalled()
    finishScene()
    expect(scene()).toBeNull()
  })
})
