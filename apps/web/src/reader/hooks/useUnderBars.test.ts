import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const canGoUnder = vi.hoisted(() => ({ now: true }))
const shell = vi.hoisted(() => ({
  underBars: vi.fn((under: boolean) => Promise.resolve({ under: under && canGoUnder.now, top: 41, right: 0, bottom: 24, left: 0 })),
  statusBarHidden: vi.fn(),
}))
vi.mock('../../platform', () => ({ platform: shell }))

import { useUnderBars } from './useUnderBars'

afterEach(() => { vi.clearAllMocks(); canGoUnder.now = true })

it('puts the reader under the system bars while it is open, and gives the bars back when it closes', async () => {
  const root = document.documentElement
  const { result, rerender, unmount } = renderHook(({ hide }) => useUnderBars(hide), { initialProps: { hide: false } })
  await waitFor(() => expect(result.current).toEqual({ top: 41, right: 0, bottom: 24, left: 0 }))
  expect(root.classList.contains('under-bars')).toBe(true)
  expect(root.style.getPropertyValue('--bars-top')).toBe('41px')
  expect(root.style.getPropertyValue('--bars-bottom')).toBe('24px')
  expect(shell.statusBarHidden).not.toHaveBeenCalled()

  // The reader's bars hide: the status bar hides with them, and shows again with them.
  rerender({ hide: true })
  expect(shell.statusBarHidden).toHaveBeenLastCalledWith(true)
  rerender({ hide: false })
  expect(shell.statusBarHidden).toHaveBeenLastCalledWith(false)

  unmount()
  expect(shell.underBars).toHaveBeenLastCalledWith(false)
  expect(root.classList.contains('under-bars')).toBe(false)
  expect(root.style.getPropertyValue('--bars-top')).toBe('')
})

it('leaves the page inside the bars, and the status bar shown, on an Android that cannot go under them', async () => {
  canGoUnder.now = false
  const { result } = renderHook(() => useUnderBars(true))
  await waitFor(() => expect(shell.underBars).toHaveBeenCalledWith(true))
  await Promise.resolve()
  expect(result.current).toBeNull()
  expect(document.documentElement.classList.contains('under-bars')).toBe(false)
  expect(shell.statusBarHidden).not.toHaveBeenCalled()
})
