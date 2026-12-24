import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReaderMore } from './ReaderMore'

const settings = vi.fn()
const report = vi.fn()
const more = () => screen.getByRole('button', { name: 'More options' })
const item = (name: string) => screen.getByRole('menuitem', { name })
const open = (account = true) => {
  render(<ReaderMore onSettings={settings} onReport={account ? report : undefined} onOpen={() => {}} />)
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
    render(<ReaderMore onSettings={settings} onOpen={() => {}} />)
    more().focus()
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(more()).toHaveFocus()
  })

  it('has no Report a problem for a guest: it needs an account', () => {
    open(false)
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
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
