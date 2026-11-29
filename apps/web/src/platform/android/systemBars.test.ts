import { expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}) }))

import { isDark, readRgb } from './systemBars'

it('reads the page colour, and takes a transparent page as no colour', () => {
  expect(readRgb('rgb(250, 250, 250)')).toEqual({ r: 250, g: 250, b: 250 })
  expect(readRgb('rgba(10, 10, 10, 1)')).toEqual({ r: 10, g: 10, b: 10 })
  expect(readRgb('rgba(0, 0, 0, 0)')).toBeNull()
  expect(readRgb('rgba(0, 0, 0, 0.0)')).toBeNull()
  expect(readRgb('transparent')).toBeNull()
})

it('asks for light icons only on a dark page (sepia is light)', () => {
  expect(isDark({ r: 10, g: 10, b: 10 })).toBe(true)
  expect(isDark({ r: 244, g: 236, b: 216 })).toBe(false)
  expect(isDark({ r: 250, g: 250, b: 250 })).toBe(false)
})
