import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { BarDiscuss } from '../BarDiscuss'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

const phoneWidth = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
const CLAUDE = { clientName: 'Claude' }
const CHATGPT = { clientName: 'ChatGPT' }
const ready = (...grants: object[]) => ({ phase: 'ready', shared: { brief: 'b', cut: false }, grants }) as never

const renderBar = (props: Partial<Parameters<typeof BarDiscuss>[0]> = {}) => {
  const onShare = vi.fn()
  const onOpenChange = vi.fn()
  const view = render(<MemoryRouter><BarDiscuss label="Discuss with your assistant" title="The Pond" state={undefined} onShare={onShare} onOpenChange={onOpenChange} {...props} /></MemoryRouter>)
  return { onShare, onOpenChange, view }
}

describe('BarDiscuss (#1885)', () => {
  it('a tap shares the chapter the reader is in and opens the panel under the bar; a tap in the book closes it', () => {
    const { onShare, onOpenChange } = renderBar()
    fireEvent.click(screen.getByRole('button', { name: 'Discuss with your assistant' }))
    expect(onShare).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('group', { name: 'Discuss with your assistant' })).toHaveTextContent('The Pond')
    fireEvent.blur(window)
    expect(screen.queryByRole('group')).toBeNull()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('a chapter already shared is not shared again: the panel offers to open the chat', () => {
    const { onShare } = renderBar({ state: { phase: 'ready', shared: { brief: 'b', cut: false }, grants: [] } as never })
    fireEvent.click(screen.getByRole('button', { name: 'Discuss with your assistant' }))
    expect(onShare).not.toHaveBeenCalled()
    expect(screen.getByTestId('v2-discuss-open')).toBeVisible()
  })

  it('on a phone the panel is a sheet at the bottom, in the theme of the reading screen; its close button closes it', () => {
    phoneWidth()
    const { onOpenChange } = renderBar({ state: ready(CLAUDE) })
    fireEvent.click(screen.getByRole('button', { name: 'Discuss with your assistant' }))
    const sheet = screen.getByRole('dialog', { name: 'Discuss with your assistant' })
    expect(sheet).toHaveClass('reader-sheet')
    expect(sheet).toHaveTextContent('The Pond')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('one assistant connected: the button names it, and there is no switch', () => {
    renderBar({ state: ready(CHATGPT) })
    fireEvent.click(screen.getByRole('button', { name: 'Discuss with your assistant' }))
    expect(screen.getByRole('button', { name: 'Open in ChatGPT' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Choose Claude or ChatGPT' })).toBeNull()
  })

  it('two connected: no name before a choice; the choice opens that chat, and the button then names it', () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    renderBar({ state: ready(CLAUDE, CHATGPT) })
    fireEvent.click(screen.getByRole('button', { name: 'Discuss with your assistant' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open the chat' }))
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Claude' }))
    expect(String(open.mock.calls[0][0])).toMatch(/^https:\/\/claude\.ai\//)
    expect(screen.getByRole('button', { name: 'Open in Claude' })).toBeVisible()
    // The switch stays: the other assistant is one choice away.
    fireEvent.click(screen.getByRole('button', { name: 'Choose Claude or ChatGPT' }))
    // The named button does what it says while the choice is open.
    fireEvent.click(screen.getByRole('button', { name: 'Open in Claude' }))
    expect(open).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Choose Claude or ChatGPT' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'ChatGPT' }))
    expect(screen.getByRole('button', { name: 'Open in ChatGPT' })).toBeVisible()
  })
})
