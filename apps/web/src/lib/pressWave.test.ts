import { afterEach, describe, expect, it, vi } from 'vitest'
import { startPressWave } from './pressWave'

const animate = vi.fn()
Element.prototype.animate = animate as never
startPressWave()

describe('startPressWave', () => {
  afterEach(() => animate.mockClear())
  const click = (html: string, detail = 1) => {
    document.body.innerHTML = html
    document.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
    return animate.mock.calls.length
  }

  it('aTapOnAMainButton_Waves_AlsoWhenItsWorkDisablesIt', () => {
    document.body.innerHTML = '<button class="press-main">Save</button>'
    const button = document.querySelector('button')!
    button.addEventListener('click', () => { button.disabled = true })
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(animate).toHaveBeenCalledTimes(1)
  })

  it('noWave_Keyboard_SmallButton_ReadingScreen', () => {
    expect(click('<button class="press-main">Save</button>', 0)).toBe(0)
    expect(click('<button>Copy</button>')).toBe(0)
    expect(click('<main class="v2-reader"></main><button class="press-main">Send</button>')).toBe(0)
  })
})
