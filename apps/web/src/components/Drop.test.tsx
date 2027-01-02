import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Drop, dropAt } from './Drop'

const A = { l: 0, t: 0, r: 80, b: 30 }
const B = { l: 200, t: 0, r: 260, b: 30 }

describe('dropAt', () => {
  it('startsAndEnds_Exactly', () => {
    for (const [from, to] of [[A, B], [B, A]]) {
      const [start, end] = [dropAt(from, to, 0), dropAt(from, to, 1)]
      for (const k of ['l', 't', 'r', 'b'] as const) {
        expect(start[k]).toBeCloseTo(from[k])
        expect(end[k]).toBeCloseTo(to[k])
      }
    }
  })

  it('theFrontEdgeGoesFirst_TheBackOneCatchesUp_ThenASquash_BothWays', () => {
    const right = dropAt(A, B, 0.3)
    expect(right.r - right.l).toBeGreaterThan(120)
    expect(dropAt(A, B, 0.8).l).toBeGreaterThan(B.l)
    const left = dropAt(B, A, 0.3)
    expect(left.r - left.l).toBeGreaterThan(120)
    expect(dropAt(B, A, 0.8).r).toBeLessThan(A.r)
  })
})

describe('Drop', () => {
  const boxes: Record<string, typeof A> = { one: A, two: B, below: { ...A, t: 40, b: 70 } }
  const animate = vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => ({ cancel: () => {}, playState: 'running', currentTime: 138 }))
  function setup() {
    animate.mockClear()
    Element.prototype.animate = animate as never
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const b = boxes[this.id] ?? { l: 0, t: 0, r: 0, b: 0 }
      return { left: b.l, top: b.t, right: b.r, bottom: b.b, width: b.r - b.l, height: b.b - b.t, x: b.l, y: b.t, toJSON: () => ({}) }
    })
    const ui = (at: string | null) => <div>{['one', 'two', 'below'].map((id) => <button key={id} id={id} aria-label={id} aria-pressed={id === at} />)}<Drop /></div>
    const view = render(ui('one'))
    return { layer: view.container.querySelector<HTMLElement>('.drop')!, choose: (at: string | null) => act(async () => view.rerender(ui(at))) }
  }
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    delete (Element.prototype as Partial<Element>).animate
  })

  it('theFirstLook_NoMotion_AChoice_Stretches_TheSecondTapGoesOnFromTheMiddle', async () => {
    const { layer, choose } = setup()
    expect(layer.style.opacity).toBe('1')
    expect(animate).not.toHaveBeenCalled()
    await choose('two')
    expect(animate.mock.calls[0][1].duration).toBe(460)
    await choose('one')
    const mid = dropAt(A, B, 0.3)
    expect(String(animate.mock.calls[1][0][0].clipPath)).toContain(`${mid.l}px round`)
  })

  it('anotherRow_Appears_NoneChosen_Hides', async () => {
    const { layer, choose } = setup()
    await choose('below')
    expect(animate.mock.calls[0][0]).toEqual([{ opacity: 0 }, { opacity: 1 }])
    await choose(null)
    expect(layer.style.opacity).toBe('0')
  })

  it('reducedMotion_TheMarkIsThereAtOnce', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { layer, choose } = setup()
    await choose('two')
    expect(animate).not.toHaveBeenCalled()
    expect(layer.style.width).toBe('260px')
  })
})
