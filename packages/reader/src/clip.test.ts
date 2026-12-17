// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { clipBook, clipDocument } from './clip.mjs'

const bytes = (s: string) => new TextEncoder().encode(s)

describe('HTML clips', () => {
  it('aClippedArticle_OpensAsOneSectionBookWithItsText_ScriptsAndHandlersGone', () => {
    const article = '﻿<div id="readability-page-1"><h1>On walking</h1><p onclick="x()">Café <a href="https://e.tst/p">source</a> '
      + '<a href="java\tscript:alert(1)">trap</a></p><script>alert(1)</script><img src="https://e.tst/a.png" alt="A chart" onerror="alert(2)">'
      + '<img src="data:image/png;base64,AA"><iframe src="https://e.tst"></iframe><svg onload="alert(3)"><circle r="1"/></svg>'
      + '<form action="https://e.tst"><input name="p"></form><custom-el>kept text</custom-el></div>'
    const { html, title } = clipDocument(bytes(article))
    expect(title).toBe('On walking')
    expect(html).toBe('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="readability-page-1"><h1>On walking</h1>'
      + '<p>Café <a href="https://e.tst/p">source</a> <a>trap</a></p><a href="https://e.tst/a.png">Image: A chart ↗</a>'
      + '<img src="data:image/png;base64,AA">kept text</div></body></html>')
    const book = clipBook(bytes(article))
    expect(book.sections).toHaveLength(1)
    expect(book.sections[0].createDocument().body.textContent).toContain('Café source trap')
  })

  it('anImageOnTheWeb_ALinkToItsSite_NamedByItsAlt', () => {
    // The page shows no image from the web (CSP): the reader opens it on its site. Never a javascript: or relative src.
    const article = '<p><img src="https://e.tst/b.png" alt="Image"><img src="https://e.tst/c.png"><img src="/rel.png" alt="kept alt">'
      + '<img src="javascript:alert(1)" alt="trap"><img src="https://t.tst/pixel.gif" alt=""></p>'
      + '<p><a href="https://e.tst/full.jpg"><img src="https://e.tst/t.jpg" alt="Map"> caption</a></p>'
    const { html } = clipDocument(bytes(article))
    // A decorative image (alt="") leaves nothing; one in a link stays its alt, never a link in a link.
    expect(html).toContain('<p><a href="https://e.tst/b.png">Image ↗</a><a href="https://e.tst/c.png">Image ↗</a>kept alttrap</p>'
      + '<p><a href="https://e.tst/full.jpg">Map caption</a></p>')
  })

  it('anArticleWithImagesInItsFile_ItsSizeIsItsText', () => {
    // The pages and the time left come from the section's size: megabytes of images must not make thousands of pages.
    const text = '<p>Steve is shy.</p>'
    const image = `<img src="data:image/jpeg;base64,${'A'.repeat(100_000)}" alt="">`
    const plain = clipBook(bytes(text)).sections[0].size
    // An image counts as about half a page of text (1000 characters, plus its tag), never as its 100 kB.
    const more = clipBook(bytes(text + image)).sections[0].size - plain
    expect(more).toBeGreaterThanOrEqual(1000)
    expect(more).toBeLessThan(1100)
  })

  it('aCraftedClip_CannotHangTheReader', () => {
    // Thousands of children unwrapped (a loop, never a spread) and deep nesting: sanitized in bounded time.
    const crafted = `<custom-el>${'<b>x</b>'.repeat(3000)}</custom-el>${'<span>'.repeat(1000)}deep${'</span>'.repeat(1000)}`
    const t0 = performance.now()
    const { html } = clipDocument(bytes(crafted))
    expect(html).toContain('deep')
    expect(performance.now() - t0).toBeLessThan(5000)
  })
})
