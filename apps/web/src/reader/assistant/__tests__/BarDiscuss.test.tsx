import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { BarDiscuss } from '../BarDiscuss'

afterEach(cleanup)

const renderBar = (props: Partial<Parameters<typeof BarDiscuss>[0]> = {}) => {
  const onShare = vi.fn()
  const onOpenChange = vi.fn()
  const view = render(<MemoryRouter><BarDiscuss label="Discuss with your assistant" title="The Pond" state={undefined} onShare={onShare} onDismiss={() => {}} onOpenChange={onOpenChange} {...props} /></MemoryRouter>)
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
})
