import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// #1947: 18 CSS variables were read by the screens but defined nowhere. A `var(--x)` with no
// definition takes its fallback (often a light-theme color, so dark mode broke) or no value at
// all. Every name that the app reads must be defined: in theme.css, in another CSS file, or set
// from the code (`'--x'`).
const SRC = resolve(__dirname, '../..')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : files(path)
    return /\.(css|tsx?)$/.test(e.name) ? [path] : []
  })
}

describe('CSS variables', () => {
  it('every variable that the app reads is defined', () => {
    const used = new Set<string>()
    const defined = new Set<string>()
    for (const file of files(SRC)) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) used.add(m[1])
      for (const m of text.matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1])
      for (const m of text.matchAll(/['"`](--[\w-]+)['"`]/g)) defined.add(m[1])
    }
    const undefinedNames = [...used].filter((name) => !defined.has(name)).sort()
    expect(undefinedNames).toEqual([])
  })

  // #1948: theme.css (app) and reader.css (reading screen) define every theme token, so a fallback
  // (`var(--color-text, #111)`) never applies. It only hides a raw color from the next palette
  // change. Write `var(--color-text)`.
  it('a theme token has no fallback', () => {
    const names = (file: string, pattern: RegExp) =>
      [...readFileSync(resolve(SRC, file), 'utf8').matchAll(pattern)].map((m) => m[1])
    const tokens = new Set([
      ...names('styles/theme.css', /^\s*(--[\w-]+)\s*:/gm),
      ...names('styles/reader.css', /^\s*(--reader-[\w-]+)\s*:/gm),
    ])
    const withFallback = files(SRC)
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) =>
        [...readFileSync(file, 'utf8').matchAll(/var\(\s*(--[\w-]+)\s*,/g)]
          .filter((m) => tokens.has(m[1]))
          .map((m) => `${file.slice(SRC.length + 1)}: ${m[1]}`))
    expect(withFallback).toEqual([])
  })
})
