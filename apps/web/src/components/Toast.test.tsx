import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Toast } from './Toast'

describe('Toast', () => {
  it('does not close the toast that takes its place when it leaves during its fade-out', () => {
    vi.useFakeTimers()
    try {
      const onClose = vi.fn()
      const { rerender } = render(<Toast key="a" message="Alice" duration={1000} onClose={onClose} />)
      act(() => { vi.advanceTimersByTime(1000) }) // the fade-out starts
      rerender(<Toast key="b" message="Bob" duration={1000} onClose={onClose} />)
      act(() => { vi.advanceTimersByTime(300) }) // the first toast's fade-out would end here
      expect(onClose).not.toHaveBeenCalled()
      act(() => { vi.advanceTimersByTime(1000) })
      expect(onClose).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })
})
