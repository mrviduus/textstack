import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k.replace(/^home\.(galaxy\.)?/, '') }) }))
vi.mock('../../LocalizedLink', () => ({ LocalizedLink: ({ to, children }: { to: string; children: string }) => <a href={to}>{children}</a> }))

import { Galaxy } from '../Galaxy'

const button = (name: string) => screen.getByRole('button', { name })
const title = () => screen.getByRole('heading', { level: 1 }).textContent

describe('The galaxy of the landing page', () => {
  beforeEach(() => {
    // jsdom has no canvas: the levels must work with no drawing.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    render(<Galaxy still={false} onToggleMotion={() => {}} />)
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('changes the level on a click only, and gives the focus to the trail', () => {
    fireEvent.pointerMove(button('topics.science.name'))
    expect(button('topics.science.name').hasAttribute('data-on')).toBe(true)
    fireEvent.focus(button('topics.fiction.name'))
    fireEvent.wheel(button('topics.fiction.name'))
    expect(title()).toBe('hero.title')

    fireEvent.click(button('topics.science.name'), { detail: 1 })
    expect(title()).toBe('topics.science.name')
    expect(document.activeElement).toBe(button('shelf'))
  })

  it('lights nothing when a point comes under a mouse that does not move', () => {
    fireEvent.pointerEnter(button('topics.science.name'))
    expect(button('topics.science.name').hasAttribute('data-on')).toBe(false)
  })

  it('opens one level on a double click', () => {
    fireEvent.click(button('topics.science.name'), { detail: 1 })
    fireEvent.click(button('books.cosmos.short'), { detail: 2 })
    expect(title()).toBe('topics.science.name')
  })

  it('keeps the shelf and the book on the way back', () => {
    fireEvent.click(button('topics.sciFi.name'))
    fireEvent.click(button('books.solaris.short'))
    expect(screen.getByText('books.solaris.question')).toBeTruthy()
    fireEvent.click(button('shelf'))
    expect(title()).toBe('topics.sciFi.name')
    expect(button('books.solaris.short').hasAttribute('data-on')).toBe(true)
    expect(button('book')).toHaveProperty('disabled', true)
    fireEvent.click(button('library'))
    expect(button('topics.sciFi.name').hasAttribute('data-on')).toBe(true)
  })

  it('sends the visitor to the library', () => {
    expect(screen.getByRole('link', { name: 'hero.startReading' }).getAttribute('href')).toBe('/library')
  })
})
