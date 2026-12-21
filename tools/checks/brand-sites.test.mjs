// #2029: the admin shell and the docs site show the Odyssey mark (tools/brand/odyssey.svg) in the browser tab, and
// the docs site has the app's green accent, not the old orange.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

const path = (p) => new URL(`../../${p}`, import.meta.url)
const read = (p) => readFileSync(path(p), 'utf8')
const mark = read('tools/brand/odyssey.svg').replace(/\s*width="[^"]*"/, '').trim()
const theme = read('apps/web/src/styles/theme.css')
const token = (name, dark) => new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(theme.split('html.dark')[dark ? 1 : 0])?.[1]

describe('admin and docs brand', () => {
  it('the admin tab, its manifest and its bar color show the mark and the app page color', () => {
    expect(read('apps/admin/public/favicon/favicon.svg').trim()).toBe(mark)
    expect(read('apps/admin/index.html')).toContain(`<meta name="theme-color" content="${token('--color-bg')}">`)
    expect(JSON.parse(read('apps/admin/public/site.webmanifest')).theme_color).toBe(token('--color-bg'))
  })

  it('the docs site has a favicon (the mark) and the app accent in both themes', () => {
    expect(existsSync(path('tools/docs-site/public/favicon.svg'))).toBe(true)
    expect(read('tools/docs-site/public/favicon.svg').trim()).toBe(mark)
    const css = read('tools/docs-site/src/theme.css')
    expect(css).toContain(`--sl-color-accent: ${token('--color-brand', true)};`)
    expect(css).toContain(`--sl-color-accent: ${token('--color-brand')};`)
    expect(css).not.toMatch(/#ff922b|#d9480f/i)
  })
})
