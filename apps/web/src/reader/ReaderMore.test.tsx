import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderMore } from './ReaderMore'

const settings = vi.fn()
const report = vi.fn()
const more = () => screen.getByRole('button', { name: 'More options' })
const item = (name: string) => screen.getByRole('menuitem', { name })
const open = () => {
  render(<ReaderMore onSettings={settings} onReport={report} onOpen={() => {}} />)
  fireEvent.click(more())
}

describe('the ⋯ menu of the reading screen (#2103)', () => {
  beforeEach(() => { settings.mockReset(); report.mockReset() })
  afterEach(() => vi.unstubAllGlobals())

  it('opens the reading settings or the report form, closes, and leaves the focus on ⋯', () => {
    open()
    fireEvent.click(item('Report a problem'))
    expect(report).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(more()).toHaveFocus()
    fireEvent.click(more())
    fireEvent.click(item('Reading settings'))
    expect(settings).toHaveBeenCalledOnce()
  })

  it('on a phone, the closed sheet gives the focus back to ⋯', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    render(<ReaderMore onSettings={settings} onReport={report} onOpen={() => {}} />)
    more().focus()
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(more()).toHaveFocus()
  })

  it('a guest has the settings only: one tap opens them, with no menu of one item', () => {
    render(<ReaderMore onSettings={settings} onOpen={() => {}} />)
    expect(screen.queryByRole('button', { name: 'More options' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reading settings' }))
    expect(settings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('the arrows go through the items, Escape closes, and the reader behind gets none of these keys', () => {
    const page = vi.fn()
    addEventListener('keydown', page)
    open()
    expect(item('Reading settings')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(item('Report a problem')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(item('Reading settings')).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(more()).toHaveFocus()
    expect(page).not.toHaveBeenCalled()
    removeEventListener('keydown', page)
  })
})
