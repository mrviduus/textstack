import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const back = vi.hoisted(() => ({ handlers: [] as (() => void)[] }))
vi.mock('../platform', () => ({
  platform: {
    onBackButton: (h: () => void) => {
      back.handlers.push(h)
      return () => { back.handlers.splice(back.handlers.indexOf(h), 1) }
    },
  },
}))

import { ReaderPanel } from './ReaderPanel'

const onClose = vi.fn()
const panel = (open = true) => (
  <ReaderPanel open={open} onClose={onClose} label="Contents" className="reader-toc-drawer" focus="[aria-current]">
    {() => (<><button>One</button><button aria-current="true">Two</button></>)}
  </ReaderPanel>
)

describe('a reader panel', () => {
  afterEach(() => { onClose.mockReset(); back.handlers.length = 0 })

  it('on a wide screen is the side drawer, and the Back key closes it', () => {
    render(panel())
    expect(screen.getByRole('dialog', { name: 'Contents' })).toHaveClass('reader-toc-drawer')
    expect(screen.getByText('Two')).toHaveFocus()
    expect(back.handlers).toHaveLength(1)
    back.handlers[0]()
    expect(onClose).toHaveBeenCalledOnce()
    onClose.mockReset()
    // Escape closes it and goes no further (the reader behind has its own Escape).
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    fireEvent.keyDown(screen.getByText('Two'), { key: 'Escape' })
    window.removeEventListener('keydown', behind)
    expect(onClose).toHaveBeenCalledOnce()
    expect(behind).not.toHaveBeenCalled()
  })

  it('closed, shows nothing and gives the focus back', () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const { rerender } = render(panel())
    rerender(panel(false))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
    opener.remove()
  })
})
