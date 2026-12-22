import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// #2025: the web icons come from the Odyssey mark (tools/brand/odyssey.svg, tools/brand/icons.mjs).
// A phone that installs the site cuts a maskable icon to its own shape, and iOS fills a transparent corner
// with black: those icons must be opaque to the edge.
const WEB = resolve(__dirname, '../..')
const PUBLIC = resolve(WEB, 'public')
const read = (path: string) => readFileSync(path, 'utf8')

/** Width, height and color type of a PNG (its IHDR chunk). Color type 2 = RGB, no alpha channel. */
function png(file: string) {
  const bytes = readFileSync(resolve(PUBLIC, file.replace(/^\//, '')))
  expect(bytes.subarray(1, 4).toString()).toBe('PNG')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colorType: bytes[25] }
}

interface Icon { src: string; sizes: string; type: string; purpose: string }
const manifest = JSON.parse(read(resolve(PUBLIC, 'site.webmanifest'))) as {
  description: string; theme_color: string; background_color: string; icons: Icon[]
}
const html = read(resolve(WEB, 'index.html'))
const token = (name: string, block: string) => new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(block)?.[1]
const theme = read(resolve(WEB, 'src/styles/theme.css'))
const [light, dark] = [theme.split('html.dark')[0], theme.split('html.dark')[1]]

describe('web icons', () => {
  it('the manifest has an "any" and a "maskable" icon at 192 and 512, each file its stated size', () => {
    for (const purpose of ['any', 'maskable']) {
      const icons = manifest.icons.filter((i) => i.purpose === purpose)
      expect(icons.map((i) => i.sizes).sort()).toEqual(['192x192', '512x512'])
      for (const icon of icons) {
        const { width, height } = png(icon.src)
        expect(`${width}x${height}`).toBe(icon.sizes)
      }
    }
  })

  it('the maskable icons and the apple touch icon are opaque', () => {
    for (const icon of manifest.icons.filter((i) => i.purpose === 'maskable')) expect(png(icon.src).colorType).toBe(2)
    expect(png('apple-touch-icon.png')).toEqual({ width: 180, height: 180, colorType: 2 })
  })

  it('the favicon is the Odyssey mark', () => {
    const mark = read(resolve(WEB, '../../tools/brand/odyssey.svg')).replace(/\s*width="[^"]*"/, '').trim()
    expect(read(resolve(PUBLIC, 'favicon.svg')).trim()).toBe(mark)
  })

  it('the browser bar takes the page color of each theme; the manifest says what the landing page says', () => {
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${token('--color-bg', light)}" />`)
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${token('--color-bg', dark)}" />`)
    expect(manifest.theme_color).toBe(token('--color-bg', light))
    expect(manifest.background_color).toBe(token('--color-bg', light))
    expect(html).toContain(`<meta name="description" content="${manifest.description}">`)
  })
})
