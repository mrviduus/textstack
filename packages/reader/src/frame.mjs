// The web host's frame (#1219, #1225): the generated page split in files, served as its own same-origin
// document and embedded with `<iframe src>`. Not srcdoc: a srcdoc frame inherits the app's CSP, which refuses
// the page's nonce'd scripts (prodCsp.check.mjs, README "Web, its own document").
//   - the shell, READER_FRAME_PATH: the page's head (its CSP), the host shim inline, and a `<script src>` of
//     the page code, all under one nonce placeholder filled per response. Small and `no-store`.
//   - the page script, `page.<hash>.js`: the page's code without the format readers and the fonts, content-hashed
//     and `immutable`, so opening a book does not download it again (ADR-029 Decision 4 as amended 2026-11-11).
//   - the parts, `page.<hash>.js` too: one file per format reader and font family. The page loads a part with a
//     `<script src>` under its own nonce when a book or a setting needs it (page.mjs `part`).
// `serveReaderFrame` is the one place that serves both: the Vite dev and preview servers use it and the check
// tests it; the production build writes the same files (`readerFrameFiles`) for nginx.
// The Android shell (apps/android) ships the files and serves the shell itself, as nginx does: ReaderFrameClient.java,
// held equal to the path, the placeholder and READER_FRAME_HEADERS here by apps/android check-reader-frame.mjs.
import { createHash, randomBytes } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { splitFormats } from './carrier.mjs'
import { READER_DIR, READER_FRAME_PATH, READER_SCRIPT_PATH } from './framePath.mjs'
import { readerPageHtml } from './readerPage.generated.ts'

export { READER_DIR, READER_FRAME_PATH, READER_SCRIPT_PATH }

/**
 * The shell's nonce placeholder. Fails closed: `%` is outside the CSP nonce grammar, so a shell served unfilled
 * has no valid script source (every script refused, the page script too), and no book script can carry a nonce
 * that matches it. Not the page's own placeholder (`__READER_NONCE__`), which is a valid nonce-source.
 * Whoever serves the file replaces it per response (nginx: `sub_filter` with `$request_id`).
 */
export const FRAME_NONCE_PLACEHOLDER = '%READER_FRAME_NONCE%'

/**
 * The shell's own response headers. Its own CSP is the page's meta one; this header adds only what a meta CSP
 * cannot carry. A location serving the file must send all of these itself: nginx drops every server-level
 * add_header there (#857), and those include `frame-ancestors 'none'` and X-Frame-Options DENY, which would
 * refuse the frame.
 */
export const READER_FRAME_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "frame-ancestors 'self'",
  // no-transform: an edge (Cloudflare) must not rewrite the shell; an injected script breaks the nonce CSP.
  'Cache-Control': 'no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // The location's own headers drop the server-level X-Robots-Tag (#857): the shell says it itself.
  'X-Robots-Tag': 'noindex',
}

/** The page script's headers: a JS type under nosniff, cached for a year (its name changes with its bytes). */
export const READER_SCRIPT_HEADERS = {
  'Content-Type': 'text/javascript; charset=utf-8',
  'Cache-Control': 'public, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
}

/**
 * The page's message bridge, under the shell's nonce, before the page script. The page calls it by the name of the
 * old Expo host's bridge (`ReactNativeWebView`). Out:
 * `ReactNativeWebView.postMessage(json)` goes to the parent, at this document's own origin only. In: `{ call,
 * args }` from the parent window at that origin only becomes `window.__fol[call](...args)`; `openBytes` hands
 * the page a blob: URL of the transferred bytes for `openUrl`; `describeBytes(blob, id)` (#1426) a blob: URL of the
 * posted Blob itself (a File: cloned by reference, never a second copy of the bytes) for `describe(id, url)`.
 * `self.origin`, not `location.origin`: the same
 * in a document of its own (same-origin with its host), and still the real origin where a document has no URL
 * of its own (srcdoc).
 */
const HOST_SHIM = `
window.ReactNativeWebView = { postMessage: (json) => parent.postMessage(json, self.origin) };
let bookUrl = null, describeUrl = null;
addEventListener('message', (e) => {
  if (e.source !== parent || e.origin !== self.origin || !Array.isArray(e.data?.args)) return;
  const { call, args } = e.data;
  if (call === 'describeBytes') {
    if (!(args[0] instanceof Blob)) return;
    if (describeUrl) URL.revokeObjectURL(describeUrl);
    describeUrl = URL.createObjectURL(args[0]);
    return window.__fol.describe(args[1], describeUrl);
  }
  if (call !== 'openBytes') return Object.hasOwn(window.__fol, call) && window.__fol[call](...args);
  if (bookUrl) URL.revokeObjectURL(bookUrl);
  bookUrl = URL.createObjectURL(new Blob([args[0]]));
  window.__fol.openUrl(bookUrl, args[1], args[2]);
});`

const PAGE_TAIL = '</script></body></html>'
let files
/**
 * The files: `shell` (FRAME_NONCE_PLACEHOLDER in its CSP and both script tags), `scriptPath` (the page script the
 * shell loads) and `scripts` (the page script and every part, by path). The script tag carries `integrity`, and the
 * page script carries each part's path and `integrity` (`__TS_PARTS`), so a swapped file is refused rather than run
 * under the nonce. A part only puts its string in `__TS_FORMATS`, where the inline page has it from the start. The
 * page runs it as an inline script under the same nonce (page.mjs reads it from `document.currentScript`, which an
 * external script has as well).
 */
export function readerFrameFiles() {
  if (files) return files
  // readerPageHtml takes a real nonce only: fill a random one, then swap it for the placeholder. Random,
  // so it cannot already occur in the page (a fixed string might, in pdf.js's base64 cMaps).
  const sentinel = randomBytes(16).toString('hex')
  const page = readerPageHtml(sentinel)
  const open = `<body><script nonce="${sentinel}">`
  const at = page.indexOf(open)
  if (page.split(sentinel).length !== 3 || at < 0 || !page.endsWith(PAGE_TAIL))
    throw new Error('readerFrameFiles: the page must be its head, then <body> with one nonce\'d script and nothing after it')
  const { parts, page: code } = splitFormats(page.slice(at + open.length, -PAGE_TAIL.length))
  const scripts = {}
  const add = (body) => {
    const sha384 = createHash('sha384').update(body).digest()
    const src = `${READER_DIR}page.${sha384.toString('hex').slice(0, 16)}.js`
    scripts[src] = body
    return { src, integrity: `sha384-${sha384.toString('base64')}` }
  }
  const named = Object.fromEntries(parts.map(([name, text]) => [name, add(`__TS_FORMATS.${name} = ${text};\n`)]))
  const { src: scriptPath, integrity } = add(`var __TS_FORMATS = {}, __TS_PARTS = ${JSON.stringify(named)};\n${code}`)
  const head = page.slice(0, at).split(sentinel).join(FRAME_NONCE_PLACEHOLDER)
  const N = FRAME_NONCE_PLACEHOLDER
  const shell = `${head}<body><script nonce="${N}">${HOST_SHIM}</script>`
    + `<script nonce="${N}" src="${scriptPath}" integrity="${integrity}"></script></body></html>`
  return (files = { shell, scriptPath, scripts })
}

/**
 * The files as a build wrote them to `<distDir>/reader/`, as `serveReaderFrame` takes them: what `vite
 * preview` serves (`serveReaderFrame(req, res, files)`), so CI's e2e runs the bytes nginx ships, not the source.
 */
export function readerDistFiles(distDir) {
  const dir = join(distDir, READER_DIR)
  const names = readdirSync(dir).filter((f) => READER_SCRIPT_PATH.test(`${READER_DIR}${f}`))
  if (!names.length) throw new Error(`readerDistFiles: no page.<hash>.js in ${dir}`)
  return { shell: readFileSync(join(dir, 'frame.html'), 'utf8'), scripts: Object.fromEntries(names.map((f) => [`${READER_DIR}${f}`, readFileSync(join(dir, f))])) }
}

/** The shell, nonce unfilled: what the build writes and nginx fills. */
export const readerFrameTemplate = () => readerFrameFiles().shell

/** The template with `nonce` filled: what the server does per response. Only nginx's `$request_id` form. */
export function fillNonce(template, nonce) {
  if (!/^[0-9a-f]{32}$/.test(nonce)) throw new Error('fillNonce: the nonce must be 32 lower-case hex chars (16 random bytes)')
  const filled = template.split(FRAME_NONCE_PLACEHOLDER).join(nonce)
  if (filled === template) throw new Error('fillNonce: the template carries no nonce placeholder')
  return filled
}

/**
 * Serves anything under READER_DIR (any query): GET/HEAD of the shell, with its headers and a fresh nonce
 * per response; of the current page script and parts, with their immutable headers; 404 for any other path there (a stale
 * script name, never the SPA's index.html). Returns false outside READER_DIR (the caller goes on). Node
 * `http` request/response, as a Vite (connect) middleware or a plain server gets them. `files`: the source's
 * (`readerFrameFiles`, the default) or a build's (`readerDistFiles`).
 */
export function serveReaderFrame(req, res, files) {
  const path = new URL(req.url ?? '/', 'http://x').pathname
  if (!path.startsWith(READER_DIR)) return false
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return true
  }
  const { shell, scripts } = files ?? readerFrameFiles()
  const body = (b) => (req.method === 'HEAD' ? undefined : b)
  if (path === READER_FRAME_PATH) res.writeHead(200, READER_FRAME_HEADERS).end(body(fillNonce(shell, randomBytes(16).toString('hex'))))
  else if (Object.hasOwn(scripts, path)) res.writeHead(200, READER_SCRIPT_HEADERS).end(body(scripts[path]))
  else res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(body('not found'))
  return true
}
