import { describe, it, expect } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BrandMark } from '../BrandMark'

const master = readFileSync(resolve(__dirname, '../../../../../tools/brand/odyssey.svg'), 'utf8')

/** The shapes of an SVG with their geometry, with no color and no class. */
function shapes(svg: string) {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml')
  return [...root.querySelectorAll('circle, ellipse')].map((el) =>
    ['r', 'rx', 'ry', 'cx', 'cy', 'transform', 'stroke-width', 'opacity'].map((name) => el.getAttribute(name)))
}

describe('BrandMark', () => {
  it('turns once at the start of the app, again on a mouse hover, and not when the header comes back', () => {
    const first = render(<BrandMark />)
    const mark = first.container.querySelector('svg')!
    expect(mark).toHaveClass('brand-mark--turning')
    // jsdom has no AnimationEvent, so React listens for the prefixed name.
    fireEvent(mark, new Event('webkitAnimationEnd', { bubbles: true }))
    expect(mark).not.toHaveClass('brand-mark--turning')
    fireEvent.pointerEnter(mark, { pointerType: 'touch' })
    expect(mark).not.toHaveClass('brand-mark--turning')
    fireEvent.pointerEnter(mark, { pointerType: 'mouse' })
    expect(mark).toHaveClass('brand-mark--turning')
    first.unmount()

    const second = render(<BrandMark />)
    expect(second.container.querySelector('svg')).not.toHaveClass('brand-mark--turning')
  })

  it('has the shapes of the approved mark', () => {
    const { container } = render(<BrandMark />)
    const drawn = shapes(new XMLSerializer().serializeToString(container.querySelector('svg')!))
    expect(drawn).toHaveLength(5)
    expect(drawn).toEqual(shapes(master))
  })
})
