// @vitest-environment jsdom
import { Script, runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { formatsJs, html } from './carrier.mjs'
import { readerPageHtml } from './readerPage.generated'

// #1128 QA: the format readers ride in the page's one <script> as strings (`formatsJs`), and the
// whole page goes through `html()`: both from carrier.mjs, the module build.mjs writes the page with.
const NONCE = 'q7Rk2mW9xLpA4vBn8cZt0g=='

/** The page's script elements as an HTML parser sees them (DOMParser: no script runs). */
const scriptsOf = (page: string) => [...new DOMParser().parseFromString(page, 'text/html').querySelectorAll('script')].map((s) => s.textContent ?? '')

// Byte sequences that end or bend a script element, or a JS string, if the escape ever stops covering them.
const VECTORS = [
  '</script>', '</SCRIPT >', '</script\t', '</script/', '</sCrIpT\n>', '<!--', '<!-- <script>', '<!--<script></script>-->',
  '<script>', '-->', ']]>', '<![CDATA[', '\u2028', '\u2029', '\\', '\\</script>', '\\u003c/script>', '"', "'", '`', '${x}',
  '\ud800', '\udfff', '\u0000', '\r\n', '</style>', '</body></html>', '<\\/script>',
]

describe('formatsJs + html (carrier.mjs)', () => {
  it('hostileVectors_NeverEndOrBendTheScriptElement_AndRoundTripExactly', () => {
    for (const v of VECTORS) {
      const chunk = `window.__tsFormats.x = ${JSON.stringify(v)}; // ${v}`
      const page = html(formatsJs({ x: chunk }) + 'var after = 1;\n')
      const scripts = scriptsOf(page)
      expect(scripts, JSON.stringify(v)).toHaveLength(1)
      // The parser's script text is exactly what build.mjs meant to run: the carrier decodes back to the chunk.
      const ctx: { __TS_FORMATS?: Record<string, string>; after?: number } = {}
      runInNewContext(scripts[0], ctx)
      expect(ctx.__TS_FORMATS?.x, JSON.stringify(v)).toBe(chunk)
      expect(ctx.after, JSON.stringify(v)).toBe(1)
    }
  })

  it('carriedText_HasNoRawLessThan_WhateverTheChunk', () => {
    const all = VECTORS.join('')
    expect(formatsJs({ a: all, b: `${all}\n${all}` })).not.toContain('<')
  })
})

describe('the committed page, as an HTML parser reads it', () => {
  it('oneScript_CarriesEveryFormatReader_EachValidJs', () => {
    const scripts = scriptsOf(readerPageHtml(NONCE))
    expect(scripts).toHaveLength(1)
    // The script ends where the page ends: nothing of it spilled into the document or was cut short.
    expect(scripts[0].trimEnd().endsWith('})();')).toBe(true)
    const carrier = scripts[0].slice(0, scripts[0].indexOf('};\n') + 3)
    const ctx: { __TS_FORMATS?: Record<string, string> } = {}
    runInNewContext(carrier, ctx)
    expect(Object.keys(ctx.__TS_FORMATS ?? {}).sort()).toEqual(['cbz', 'dyslexic', 'fb2', 'mobi', 'pdf', 'pdfcmaps', 'pdfwasm', 'pdfworker', 'sans', 'serif'])
    for (const [k, js] of Object.entries(ctx.__TS_FORMATS!)) {
      expect(() => new Script(js), k).not.toThrow()
      // pdf.js's worker (#1204) runs in a Worker of its own, never on the page: it registers nothing there.
      if (k === 'pdfworker') { expect(js).not.toContain('__tsFormats'); continue }
      // pdf is minified (build.mjs MINIFIED): no spaces around its `=`.
      expect(js, k).toMatch(new RegExp(`window\\.__tsFormats\\.${k} ?= ?\\{`))
    }
  })
})

describe('the text area and the system bars (#1849)', () => {
  it('scrolledText_RunsToTheTopAndBottomEdges_PagesKeepClearOfTheBars', () => {
    const page = html('')
    expect(page).toContain('foliate-view{display:block;position:absolute;inset:var(--reader-safe-top,0px)')
    expect(page).toContain(':root[data-flow="scrolled"] foliate-view{top:0;bottom:0}')
  })

  it('textOnAPhone_Starts20pxHigher_NotAFixedLayoutPage_AndScrolledTextStaysAtTheEdge', () => {
    const page = html('')
    const phone = page.indexOf('@media (max-width:640px){:root:not([data-fixed]) foliate-view{top:max(0px,calc(var(--reader-safe-top,0px) - 20px))}}')
    expect(phone).toBeGreaterThan(0)
    // Equal specificity: the scrolled rule comes after it and wins.
    expect(page.indexOf(':root[data-flow="scrolled"] foliate-view')).toBeGreaterThan(phone)
  })
})
