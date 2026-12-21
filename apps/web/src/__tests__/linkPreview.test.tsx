import { describe, it, expect, vi } from 'vitest'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SeoHead } from '../components/SeoHead'

vi.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'en' }) }))

// #2026: a chat app or a social site reads the HTML without running a script. Before, only SeoHead (JavaScript)
// set the og: and twitter: tags, so a link to textstack.app showed no card. index.html now has the default tags,
// and SeoHead updates the same tags after the app starts.
const WEB = resolve(__dirname, '../..')
const html = readFileSync(resolve(WEB, 'index.html'), 'utf8')
const meta = (key: string) => new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html)?.[1]

describe('link preview', () => {
  it('index.html has a large card with the title, the description and the image, with no script', () => {
    expect(meta('og:title')).toBe(/<title>([^<]*)<\/title>/.exec(html)?.[1])
    expect(meta('og:description')).toBe(/<meta name="description" content="([^"]*)">/.exec(html)?.[1])
    expect(meta('og:image')).toBe('https://textstack.app/og-image.png')
    expect([meta('og:image:width'), meta('og:image:height')]).toEqual(['1200', '630'])
    expect(meta('twitter:card')).toBe('summary_large_image')
    expect(meta('twitter:image')).toBe(meta('og:image'))
  })

  it('the image is 1200×630, opaque and small enough for a chat app', () => {
    const file = resolve(WEB, 'public/og-image.png')
    const bytes = readFileSync(file)
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]]).toEqual([1200, 630, 2])
    expect(statSync(file).size).toBeLessThan(300_000)
  })

  it('after the app starts, each tag is on the page once, with the default image', () => {
    document.head.innerHTML = html.split('<head>')[1].split('</head>')[0]
    render(<MemoryRouter><SeoHead title="Privacy" /></MemoryRouter>)
    for (const key of ['og:title', 'og:image', 'twitter:card', 'twitter:image']) {
      expect(document.head.querySelectorAll(`meta[property="${key}"], meta[name="${key}"]`)).toHaveLength(1)
    }
    expect(document.head.querySelector('meta[property="og:image"]')?.getAttribute('content')).toMatch(/\/og-image\.png$/)
    expect(document.head.querySelector('meta[name="twitter:card"]')?.getAttribute('content')).toBe('summary_large_image')
  })
})
