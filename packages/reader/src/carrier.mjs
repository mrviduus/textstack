// The page's HTML shell (ADR-029): its CSP, the nonce placeholder, and how the script and the format
// readers ride in it. Pure: build.mjs writes the page with it, carrier.test.ts attacks it.

// The CSP is the book sandbox (ADR-029 Decision 4): sections are blob: documents that inherit this
// policy, so a book's own <script> (no nonce) cannot run, while foliate's iframes still need
// allow-scripts. default-src 'none' + blob:/data: only: nothing a book references outside its zip is
// fetched. connect-src is blob: data: for every host (the web hosts hand bytes in as blob:, frame.mjs); the
// Android page (ANDROID_CSP, readerAndroidPageHtml) adds the two directories its interceptor serves
// (bookOrigin.mjs, #1228), read by our own (nonce) script. No file: anywhere, so no app file is reachable.
// The nonce is a placeholder, never a value: a fixed nonce in a public repo is one a book can carry.
// readerPageHtml(nonce) fills it per load.
import { BOOK_CONNECT_SRC } from './bookOrigin.mjs'

export const NONCE = '__READER_NONCE__'
// PDF (#1204): pdf.js parses in a Worker made from a blob: URL of the page's own carried text (worker-src blob:), so the
// page can terminate a parse that never ends; 'wasm-unsafe-eval' compiles the wasm the page carries (OpenJPEG, JPEG 2000
// images) and runs no script: a book's script still needs the nonce, and a book's document cannot make a Worker without one.
const policy = (connect) => [`default-src 'none'`, `script-src 'nonce-${NONCE}' 'wasm-unsafe-eval'`, `style-src blob: 'unsafe-inline'`, `img-src blob: data:`,
  `font-src blob: data:`, `media-src blob: data:`, `frame-src blob:`, `worker-src blob:`, `connect-src ${connect}`, `form-action 'none'`, `base-uri 'none'`].join('; ')
/** The page's CSP as built (the web frame serves it): no host but its own blob:/data:. */
export const CSP = policy('blob: data:')
/** The Android page's CSP: the same plus the interceptor's two directories. */
export const ANDROID_CSP = policy(`blob: data: ${BOOK_CONNECT_SRC}`)

/**
 * The format readers as one JS object of strings, ahead of the page in its one script: never run until
 * page.mjs runs one under the page's own nonce. `<` is escaped in each string, so no `</script` or
 * `<!--` in a reader can end or bend the script element it travels in.
 */
export const formatsJs = (chunks) => `var __TS_FORMATS = {${Object.entries(chunks).map(([k, v]) => `${k}: ${JSON.stringify(v).replace(/</g, '\\u003c')}`).join(',\n')}};\n`

/**
 * `formatsJs` undone, for a page whose parts are files of their own (frame.mjs): each carried string by name, as the JS
 * literal it was written as, and the script after them. A literal holds no raw newline, so the separators are exact.
 */
export function splitFormats(script) {
  const open = 'var __TS_FORMATS = {', close = '};\n'
  const end = script.indexOf(close)
  if (!script.startsWith(open) || end < 0) throw new Error('splitFormats: the script does not start with its formats')
  const parts = script.slice(open.length, end).split(',\n').map((line) => {
    const at = line.indexOf(': ')
    return [line.slice(0, at), line.slice(at + 2)]
  })
  return { parts, page: script.slice(end + close.length) }
}

/** The page: `js` in its one nonce'd script, any `</script` in it escaped (case kept). */
export const html = (js) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>
html,body{margin:0;height:100%;background:#fbf8f3;color:#1f1b16}
foliate-view{display:block;position:absolute;inset:var(--reader-safe-top,0px) var(--reader-safe-right,0px) var(--reader-safe-bottom,0px) var(--reader-safe-left,0px)}
/* #2048: on a phone, text starts 4px under the system bar: 20px of the paginator's 24px margin go under it. Not a fixed
   layout: its pages have no margin. */
@media (max-width:640px){:root:not([data-fixed]) foliate-view{top:max(0px,calc(var(--reader-safe-top,0px) - 20px))}}
/* #1849: scrolled text runs to the top and bottom edges; only pages keep clear of the system bars. */
:root[data-flow="scrolled"] foliate-view{top:0;bottom:0}
:root{--reader-edge-shadow:rgba(30,15,5,.5)}
:root[data-reader-theme="sepia"]{--reader-edge-shadow:rgba(50,25,10,.6)}
:root[data-reader-theme="dark"]{--reader-edge-shadow:rgba(0,0,0,.7)}
/* #1940: a PDF's page in the theme: dark inverts it to the theme's grey (the hues kept), sepia lays it on the paper. */
:root[data-format="pdf"][data-reader-theme="dark"] foliate-view::part(filter){filter:invert(.9) hue-rotate(180deg)}
:root[data-format="pdf"][data-reader-theme="sepia"] foliate-view::part(filter){mix-blend-mode:multiply}
/* The old reader's book-edge shading, outside the book document and transparent to touches. */
body::before{content:'';position:fixed;inset:0;pointer-events:none;z-index:1;
box-shadow:inset 80px 0 60px -60px var(--reader-edge-shadow),inset -80px 0 60px -60px var(--reader-edge-shadow)}
/* On a phone it stays in the side margin of the page: it is 22px wide, and the margin is 7% (22px on a 320px screen). */
@media (max-width:640px){body::before{box-shadow:inset 36px 0 28px -28px var(--reader-edge-shadow),inset -36px 0 28px -28px var(--reader-edge-shadow)}}
</style>
</head><body><script nonce="${NONCE}">${js.replace(/<\/(script)/gi, '<\\/$1')}</script></body></html>`
