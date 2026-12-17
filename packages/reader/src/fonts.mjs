import { fontFamilyCss, readSettings } from './settings.mjs'
const publisherFonts = new WeakMap()

/**
 * A font chosen in the reader wins over the publisher's text fonts, retaining emphasis and publisher heading/code faces.
 * Each element's own inline font is kept the first time it is changed, so `original` (the book's fonts) brings all of
 * them back.
 */
export function applyFontFamily(doc, raw) {
  const family = fontFamilyCss(raw)
  const dyslexic = readSettings(raw).fontFamily === 'dyslexic'
  for (const el of doc.querySelectorAll('body, body *')) {
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.closest('svg, math')) continue
    if (!family || (!dyslexic && el.closest('pre, code, kbd, samp, h1, h2, h3, h4, h5, h6'))) {
      restore(el)
      continue
    }
    if (!publisherFonts.has(el)) publisherFonts.set(el, { value: el.style.getPropertyValue('font-family'), priority: el.style.getPropertyPriority('font-family') })
    el.style.setProperty('font-family', family, 'important')
  }
}

/** The element's own inline font again, as the book had it. */
function restore(el) {
  const original = publisherFonts.get(el)
  if (!original) return
  if (original.value) el.style.setProperty('font-family', original.value, original.priority)
  else el.style.removeProperty('font-family')
  publisherFonts.delete(el)
}
