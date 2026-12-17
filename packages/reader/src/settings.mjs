// Reading settings (#1260): pure, the page and both hosts. The host is trusted, but these values end up in CSS
// injected into book documents, so everything is read through `readChosen`: closed lists and one clamped integer.
// No string from outside ever reaches `settingsCss`.

/** px; the panel steps by FONT_STEP. */
export const FONT_MIN = 14
export const FONT_MAX = 28
export const FONT_STEP = 2
export const LINE_HEIGHTS = [1.5, 1.6, 1.65, 1.8]
/**
 * The reader's fonts (owner 2026-12-17). `serif` is TextStack, the brand face (its stored name kept: no reader's choice
 * moves). `literata`: Literata alone. `original`: the book's own fonts, no rule of ours.
 */
export const FAMILIES = ['serif', 'literata', 'sans', 'dyslexic', 'original']
/** The embedded chunk that carries a family's faces; `original` needs none. */
export const FONT_CHUNK = { serif: 'serif', literata: 'serif', sans: 'sans', dyslexic: 'dyslexic' }
/** `book`: the book's own alignment, no rule of ours (the default, owner 2026-11-13); shown first. */
export const ALIGNS = ['book', 'left', 'center', 'justify']
/** Page background and text per theme; the hosts' bars use the same colours. */
export const THEMES = {
  light: { bg: '#ffffff', fg: '#1a1a1a' },
  sepia: { bg: '#f4ecd8', fg: '#5b4636' },
  dark: { bg: '#1a1a1a', fg: '#e0e0e0' },
}
export const DEFAULTS = Object.freeze({ fontSize: 20, lineHeight: 1.6, fontFamily: 'serif', textAlign: 'book', theme: 'light' })
/** Added to the chosen line height while saved words show their translation above them (`glosses`): room for the label. */
export const GLOSS_LINE_GAP = 0.4
/** Room above the first line of each page column for a translation label over a word on it. */
export const GLOSS_TOP = '0.6em'
/** Where each host keeps the reader's choices (localStorage / AsyncStorage), as JSON. */
export const SETTINGS_KEY = 'v2reader.settings'

const VALID = {
  fontSize: (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(v))) : undefined),
  lineHeight: (v) => (LINE_HEIGHTS.includes(v) ? v : undefined),
  fontFamily: (v) => (typeof v === 'string' && FAMILIES.includes(v) ? v : undefined),
  textAlign: (v) => (typeof v === 'string' && ALIGNS.includes(v) ? v : undefined),
  // A string only: `Object.hasOwn` reads ['dark'] as 'dark' (#1260 review).
  theme: (v) => (typeof v === 'string' && Object.hasOwn(THEMES, v) ? v : undefined),
}

/**
 * The valid choices in `raw`, nothing else: an unknown key, a value off its list or of the wrong type is dropped
 * (an older shape, a damaged store). What a host stores: only what the reader chose, so a changed default still
 * reaches whoever never chose.
 */
export function readChosen(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const k of Object.keys(VALID)) {
    const v = Object.hasOwn(raw, k) ? VALID[k](raw[k]) : undefined
    if (v !== undefined) out[k] = v
  }
  return out
}

/** Whole, valid settings from anything: the defaults under the valid choices. */
export const readSettings = (raw) => ({ ...DEFAULTS, ...readChosen(raw) })

/** A stored value (JSON, or null) as choices; malformed is none. */
export function parseChosen(json) {
  try { return readChosen(JSON.parse(json)) } catch { return {} }
}

/** The reader changed something: the choices to store. A value off its list changes nothing. */
export const choose = (chosen, patch) => ({ ...readChosen(chosen), ...readChosen(patch) })

const FAMILY_CSS = {
  serif: '"TextStack", "Literata", Georgia, "Times New Roman", serif',
  literata: '"Literata", Georgia, "Times New Roman", serif',
  sans: '"TextStack Source Sans 3", system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  dyslexic: '"TextStack OpenDyslexic", sans-serif',
  original: null,
}
export const fontFamilyCss = (raw) => FAMILY_CSS[readSettings(raw).fontFamily]
/** Serif is the brand face (Latin only) with Literata behind it: a letter TextStack lacks (Cyrillic) comes from Literata. */
const FACE_FAMILY = { serif: 'Literata', literata: 'Literata', sans: 'TextStack Source Sans 3', dyslexic: 'TextStack OpenDyslexic' }
const FACES = [['regular', 400, 'normal'], ['bold', 700, 'normal'], ['italic', 400, 'italic'], ['boldItalic', 700, 'italic']]
/** Dark: images and inline SVG on a light plate, or black line art (and SVG's default black fill) vanishes. */
const DARK_PLATE = '#f0f0f0'

/**
 * The stylesheet for a book section. `raw` goes through `readSettings` again here. `fontUrl`: the page's own blob:
 * URLs for the chosen embedded font family (regular/bold/italic/bold italic). Section text takes the chosen
 * family through fonts.mjs. Text blocks take the line height; OpenDyslexic
 * replaces every font (it is an accessibility setting), and dark recolours everything (black text would vanish).
 * Explicit alignment is applied by alignment.mjs so publisher inline !important cannot override it. `glosses`: saved
 * words' translations show, so lines are GLOSS_LINE_GAP further apart. Each page column starts GLOSS_TOP lower, always:
 * the engine clips a page at the top of its text, and a translation label (a saved word's, or one shown on a tap) over a
 * word on a page's first line sits above it. `clone` gives every column (each fragment of the body) that padding.
 */
export function settingsCss(raw, fontUrl, glosses = false) {
  const s = readSettings(raw)
  const lineHeight = glosses ? +(s.lineHeight + GLOSS_LINE_GAP).toFixed(2) : s.lineHeight
  const { bg, fg } = THEMES[s.theme]
  const dyslexic = s.fontFamily === 'dyslexic'
  const urls = typeof fontUrl === 'string' ? { regular: fontUrl } : fontUrl
  // Serif's chunk carries the brand faces too, as `brand_<face>`.
  const families = s.fontFamily === 'original' ? [] : [...(s.fontFamily === 'serif' ? [['TextStack', 'brand_']] : []), [FACE_FAMILY[s.fontFamily], '']]
  const face = families.flatMap(([family, prefix]) => FACES.map(([name, weight, style]) => {
    const url = urls?.[prefix + name]
    return typeof url === 'string' && /^blob:[\w:/.-]+$/.test(url)
      ? `@font-face { font-family: "${family}"; src: url(${url}) format("woff2"); font-weight: ${weight}; font-style: ${style}; }\n` : ''
  })).join('')
  // `original`: no font-family of ours, the book's own stays.
  const family = FAMILY_CSS[s.fontFamily] ? ` font-family: ${FAMILY_CSS[s.fontFamily]} !important;` : ''
  return `${face}html, body { font-size: ${s.fontSize}px !important; line-height: ${lineHeight} !important;${family} color: ${fg} !important; background: ${bg} !important; }
p, li, blockquote, dd { line-height: inherit !important; }
body { padding-top: ${GLOSS_TOP} !important; box-decoration-break: clone !important; }${
    dyslexic ? '\nbody * { font-family: inherit !important; }' : ''}${
    s.theme === 'dark' ? `\nbody * { color: inherit !important; background-color: transparent !important; }\na:any-link { color: #8ab4f8 !important; }
img, svg { background-color: ${DARK_PLATE} !important; }` : ''}`
}
