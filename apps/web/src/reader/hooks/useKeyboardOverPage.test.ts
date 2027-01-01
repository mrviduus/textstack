import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useKeyboardOverPage } from './useKeyboardOverPage'

const resize = (width: number, height: number) => {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
  window.dispatchEvent(new Event('resize'))
}

describe('the phone keyboard goes over the page of the book', () => {
  const frame = { current: document.createElement('iframe') }
  const note = document.createElement('textarea')
  beforeEach(() => {
    document.body.append(note)
    resize(411, 891)
  })
  afterEach(() => {
    note.remove()
    frame.current.style.marginBottom = ''
    vi.unstubAllGlobals()
  })

  it('keeps the height of the page until the keyboard is gone, after the field loses the focus too', () => {
    renderHook(() => useKeyboardOverPage(frame, true))
    note.focus()
    resize(411, 555)
    expect(frame.current.style.marginBottom).toBe('-336px')
    note.blur()
    resize(411, 700)
    expect(frame.current.style.marginBottom).toBe('-191px')
    resize(411, 891)
    expect(frame.current.style.marginBottom).toBe('')
  })

  it('follows the window with no field in use, and when the phone turns', () => {
    renderHook(() => useKeyboardOverPage(frame, true))
    resize(411, 555)
    expect(frame.current.style.marginBottom).toBe('')
    note.focus()
    resize(411, 300)
    expect(frame.current.style.marginBottom).toBe('-255px')
    resize(891, 300)
    expect(frame.current.style.marginBottom).toBe('')
  })

  it('does nothing with a mouse', () => {
    renderHook(() => useKeyboardOverPage(frame, false))
    note.focus()
    resize(411, 555)
    expect(frame.current.style.marginBottom).toBe('')
  })
})
