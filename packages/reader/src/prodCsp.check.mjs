// The production-CSP gate (#1219, #1225): the web host's frame, the no-store shell + its cached page script,
// served by the one handler that serves them (frame.mjs `serveReaderFrame`, the Vite dev and preview servers'
// too), works under the app's real Content-Security-Policy, read from infra/nginx/textstack.conf, so the two
// cannot drift; and that file's reader locations send what the handler sends. A local server plays nginx; its host
// document loads an external 'self' script, as the app bundle does, embeds the page in `<iframe
// sandbox="allow-scripts allow-same-origin">`, transfers it the v2-sync EPUB (text) and then tsfonts
// (fixtures.mjs: a linked stylesheet and @font-face, so the book's blob: CSS and fonts are exercised), and
// records every CSP violation in any frame. Rows, all at once (one page each):
//   frame           <iframe src>: must open, render text, apply book CSS, load the book font, with no
//                   violation; an un-nonced script must not run; a PDF with a JPEG 2000 image opens and draws (#1204:
//                   pdf.js in a Worker from a blob: URL, OpenJPEG's wasm). Plus: a fresh hex nonce per response.
//   srcdoc-control  the served document as srcdoc, host without CSP: works (so the next row fails by CSP alone).
//   srcdoc          the same under the app CSP: never sends `ready`, refused by script-src. Why the host does
//                   not use srcdoc.
//   server-hdrs     the handler's document under the app's server-level headers (what an nginx location
//                   without its own add_header set sends, #857): refused by frame-ancestors 'none'.
//   foreign-host    another origin (localhost vs 127.0.0.1) embedding the frame: refused by frame-ancestors 'self'.
//   unfilled        the shell served without its nonce filled (a skipped sub_filter): no script runs, the page
//                   script neither, not even one carrying the placeholder as its nonce. It fails closed.
//   script-nonce    the shell with the page script's nonce attribute dropped: refused by script-src (the
//                   app's 'self' does not reach into the frame's own policy).
//   tampered        the page script with one byte more than the shell's integrity: refused, never run.
// A negative row waits the whole READY_MS for `ready` before it says "never".
//
//   node --experimental-strip-types prodCsp.check.mjs      (pnpm -C apps/web check:reader-prod-csp)
//
// Exit 1 when a row's outcome differs from the one stated above.
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RED_J2K, mobi, pdf, writeFontsEpub } from './fixtures.mjs'
import {
  FRAME_NONCE_PLACEHOLDER, READER_DIR, READER_FRAME_HEADERS, READER_FRAME_PATH, READER_SCRIPT_HEADERS, fillNonce, serveReaderFrame,
  readerFrameFiles, readerFrameTemplate,
} from './frame.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../../..')
const { chromium } = createRequire(resolve(repo, 'apps/web/package.json'))('@playwright/test')
const READY_MS = 8000
const STEP_MS = 10000
const DEADLINE_MS = 120000
setTimeout(() => { console.error(`FAIL: deadline ${DEADLINE_MS / 1000} s`); process.exit(1) }, DEADLINE_MS).unref()

const BOOK = readFileSync(resolve(repo, 'apps/web/e2e/fixtures/v2-sync.epub'))
const BOOK_TEXT = 'The Pond, paragraph 1.'
const tmp = mkdtempSync(resolve(tmpdir(), 'ts-v2-prodcsp-'))
writeFontsEpub(resolve(tmp, 'tsfonts.epub'))
const FONTS_BOOK = readFileSync(resolve(tmp, 'tsfonts.epub'))
const MOBI_TEXT = 'A MOBI paragraph through the shell.'
const MOBI_BOOK = mobi('TS MOBI', `<html><body><p>${MOBI_TEXT}</p></body></html>`)
const PDF_BOOK = pdf(1, { title: 'TS JPX', jpx: RED_J2K })
rmSync(tmp, { recursive: true, force: true })

// The server-level headers of the app's server block: its CSP and X-Frame-Options, verbatim.
const conf = readFileSync(resolve(repo, 'infra/nginx/textstack.conf'), 'utf8')
const APP_CSP = conf.match(/^ {4}add_header Content-Security-Policy "(default-src 'self';[^"]+)" always;$/m)?.[1]
const APP_XFO = conf.match(/^ {4}add_header X-Frame-Options "([^"]+)" always;$/m)?.[1]
if (!APP_CSP || !APP_XFO) { console.error('app CSP / X-Frame-Options not found in infra/nginx/textstack.conf'); process.exit(2) }
// The frame needs `frame-src 'self'` in the app CSP (#1225 put it there).
const appFrameSrc = APP_CSP.match(/(?:^|; )frame-src ([^;]*)/)?.[1] ?? ''
if (!appFrameSrc.split(' ').includes("'self'")) { console.error("the app CSP has no frame-src 'self': the reader frame cannot load"); process.exit(2) }

// The reader's nginx locations (textstack.app server), as text: what they send must be what the handler sends.
const nginxLocations = [READER_DIR].map((dir) => {
  const d = dir.replaceAll('/', '\\/')
  return {
    dir,
    frameLocation: conf.match(new RegExp(`\\n {4}location = ${d}frame\\.html \\{\\n([\\s\\S]*?)\\n {4}\\}`))?.[1] ?? '',
    scriptLocation: conf.match(new RegExp(`\\n {4}location ~ "(\\^${d}\\(?page[^"]*)" \\{\\n([\\s\\S]*?)\\n {4}\\}`)),
  }
})

const { shell: SHELL, scripts: SCRIPTS, scriptPath: SCRIPT_PATH } = readerFrameFiles()
const SCRIPT = SCRIPTS[SCRIPT_PATH]
/** The name of the part each file carries. */
const PART_OF = Object.fromEntries(Object.entries(SCRIPTS).filter(([path]) => path !== SCRIPT_PATH)
  .map(([path, body]) => [path, body.match(/^__TS_FORMATS\.(\w+) = /)[1]]))
// The web frame's own CSP (#1228): connect-src is blob:/data: only; the Android page's book origin is not in it.
const FRAME_CONNECT = SHELL.match(/connect-src ([^;"]*)/)?.[1]
if (FRAME_CONNECT !== 'blob: data:') { console.error(`the web frame's connect-src is "${FRAME_CONNECT}", not "blob: data:"`); process.exit(2) }
console.log(`ok    frame CSP: connect-src ${FRAME_CONNECT} (no Android book origin)`)
/** Must change the text it is given: a transform that no longer matches would make its row test nothing. */
const changed = (before, after) => { if (after === before) throw new Error('prodCsp.check: a row transform matched nothing'); return after }

/** `serve`: how the frame path answers for this row. */
const ROWS = [
  { id: 'frame', mode: 'src', host: APP_CSP, serve: 'handler', works: true },
  { id: 'srcdoc-control', mode: 'srcdoc', host: null, serve: 'handler', works: true },
  { id: 'srcdoc', mode: 'srcdoc', host: APP_CSP, serve: 'handler', refusedBy: 'script-src-elem' },
  { id: 'server-hdrs', mode: 'src', host: APP_CSP, serve: 'server-headers', refusedBy: 'frame-ancestors' },
  { id: 'foreign-host', mode: 'src', host: null, foreign: true, serve: 'handler', refusedBy: 'frame-ancestors' },
  { id: 'unfilled', mode: 'src', host: APP_CSP, serve: 'unfilled', refusedBy: 'script-src-elem', placeholderProbe: true },
  { id: 'script-nonce', mode: 'src', host: APP_CSP, serve: 'shell',
    shell: (s) => changed(s, s.replace(/<script nonce="[0-9a-f]{32}" src=/, '<script src=')), refusedBy: 'script-src-elem' },
  { id: 'tampered', mode: 'src', host: APP_CSP, serve: 'shell',
    shell: (s) => changed(s, s.replace(`src="${SCRIPT_PATH}"`, `src="${SCRIPT_PATH}?row=tampered"`)), refusedBy: 'integrity' },
]

// srcdoc: the host puts the served document (the handler's, nonce filled) into srcdoc; src: the frame loads it.
const HOST_JS = `
const p = new URLSearchParams(location.search);
window.__msgs = [];
const f = document.createElement('iframe');
f.setAttribute('sandbox', 'allow-scripts allow-same-origin');
f.style.cssText = 'width:800px;height:600px';
addEventListener('message', (e) => {
  if (e.source !== f.contentWindow || typeof e.data !== 'string') return;
  const m = JSON.parse(e.data);
  window.__msgs.push(m.type);
  if (m.type === 'ready') window.__open('/book.epub', 'v2-sync.epub');
});
window.__open = async (path, name) => {
  const bytes = await (await fetch(path)).arrayBuffer();
  f.contentWindow.postMessage({ call: 'openBytes', args: [bytes, name] }, location.origin, [bytes]);
};
const frameUrl = (p.get('frameOrigin') ?? '') + ${JSON.stringify(READER_FRAME_PATH)} + '?row=' + p.get('row');
if (p.get('mode') === 'src') f.src = frameUrl;
else f.srcdoc = await (await fetch(frameUrl)).text();
document.body.append(f);`

/** The parts answer 404 (`runLostParts`, alone: after the rows). */
let lostParts = false
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const row = ROWS.find((r) => r.id === url.searchParams.get('row'))
  if (url.pathname === '/host' && row) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...(row.host && { 'Content-Security-Policy': row.host }) })
    return res.end(`<!doctype html><html><head></head><body><script type="module" src="/host.js?row=${row.id}"></script></body></html>`)
  }
  if (url.pathname === '/host.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(HOST_JS)
  if (url.pathname === '/book.epub') return res.writeHead(200).end(BOOK)
  if (url.pathname === '/fonts.epub') return res.writeHead(200).end(FONTS_BOOK)
  if (url.pathname === '/book.mobi') return res.writeHead(200).end(MOBI_BOOK)
  if (url.pathname === '/book.pdf') return res.writeHead(200).end(PDF_BOOK)
  if (row?.serve === 'unfilled' && url.pathname === READER_FRAME_PATH)
    return res.writeHead(200, READER_FRAME_HEADERS).end(readerFrameTemplate())
  if (row?.serve === 'shell' && url.pathname === READER_FRAME_PATH)
    return res.writeHead(200, READER_FRAME_HEADERS).end(row.shell(fillNonce(SHELL, randomBytes(16).toString('hex'))))
  if (row?.id === 'tampered' && url.pathname === SCRIPT_PATH)
    return res.writeHead(200, READER_SCRIPT_HEADERS).end(`${SCRIPT};`)
  if (lostParts && url.pathname in PART_OF) return res.writeHead(404).end()
  if (row?.serve === 'server-headers') {
    // The handler's own document, with the headers a location that sets none of its own would send.
    const writeHead = res.writeHead.bind(res)
    res.writeHead = (status) => writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': APP_CSP, 'X-Frame-Options': APP_XFO })
  }
  if (serveReaderFrame(req, res)) return
  res.writeHead(404).end()
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const failures = []
const report = []
const check = (log, ok, what) => { log.push(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) failures.push(what) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Every part answers 404: an EPUB still opens (in a fallback font), a PDF says `open-failed`, and opens once the part is back. */
async function runLostParts(browser) {
  lostParts = true
  const page = await browser.newPage()
  await page.goto(`${base}/host?row=frame&mode=src`)
  const got = (type, n = 1) => page.waitForFunction(([t, n]) => window.__msgs.filter((x) => x === t).length >= n, [type, n], { timeout: STEP_MS }).then(() => true, () => false)
  check(report, await got('opened'), 'lost parts: an EPUB opens without its font')
  await page.evaluate(() => window.__open('/book.pdf', 'tsjpx.pdf'))
  check(report, await got('open-failed'), 'lost parts: a PDF says open-failed, after its retries')
  lostParts = false
  await page.evaluate(() => window.__open('/book.pdf', 'tsjpx.pdf'))
  check(report, await got('opened', 2), 'lost parts: the same PDF opens when its parts are there again')
  await page.close()
}

async function runRow(browser, row) {
  const log = [`\n(${row.id}) ${row.mode === 'src' ? '<iframe src>' : 'srcdoc'}, host ${row.foreign ? 'on another origin, ' : ''}`
    + `${!row.host ? 'no CSP' : row.host === APP_CSP ? 'app CSP (verbatim)' : "app CSP + frame-src 'self'"}; frame served by ${row.serve}`]
  const page = await browser.newPage()
  const violations = []
  // A frame-ancestors refusal fires no event in the embedding document, nor does an integrity mismatch: the
  // console is their only trace.
  page.on('console', (m) => {
    if (/Content Security Policy|X-Frame-Options/i.test(m.text())) violations.push(`console: ${m.text().slice(0, 220)}`)
    if (/'integrity' attribute/.test(m.text())) violations.push(`integrity: ${m.text().slice(0, 220)}`)
  })
  // The parts asked for (#2082): which files under /reader/ the frame loaded besides its shell and page script.
  const asked = []
  page.on('request', (r) => { const at = new URL(r.url()).pathname; if (at in SCRIPTS && at !== SCRIPT_PATH) asked.push(PART_OF[at]) })
  await page.exposeBinding('__violation', ({ frame }, s) => violations.push(`${s} (in ${frame.url().split(/[?#]/)[0].replace(base, '') || frame.url()})`))
  // In every frame, by CDP, past any CSP.
  await page.addInitScript(() => addEventListener('securitypolicyviolation', (e) =>
    window.__violation(`${e.effectiveDirective} ${e.blockedURI || '(inline)'}`)))
  await page.goto(row.foreign
    ? `${base.replace('127.0.0.1', 'localhost')}/host?row=${row.id}&mode=src&frameOrigin=${base}`
    : `${base}/host?row=${row.id}&mode=${row.mode}`)
  const msgs = () => page.evaluate(() => window.__msgs ?? [])
  /** Waits up to `ms` for `fn`; a working row stops at its first violation (it must have none). */
  const until = async (fn, ms = STEP_MS) => {
    for (const t0 = Date.now(); Date.now() - t0 < ms && !(row.works && violations.length); await sleep(100))
      if (await fn().catch(() => false)) return true
    return false
  }
  const reader = () => page.frames().find((f) => f.parentFrame() === page.mainFrame())
  const blobFrames = () => page.frames().filter((f) => f.url().startsWith('blob:'))
  const text = () => Promise.all(blobFrames().map((f) => f.evaluate(() => document.body?.innerText ?? '').catch(() => ''))).then((t) => t.join('\n'))
  const fontState = () => Promise.all(blobFrames().map((f) => f.evaluate(async () => {
    const el = document.getElementById('plain')
    if (!el) return null
    await document.fonts.ready
    return { css: getComputedStyle(el).fontFamily.includes('TSPlain'),
      font: [...document.fonts].some((x) => x.family.replaceAll('"', '') === 'TSPlain' && x.status === 'loaded') }
  }).catch(() => null))).then((r) => r.find(Boolean))
  /** Runs a script carrying `nonce` (null: none) in the reader document; true if it ran. */
  const probe = (nonce) => reader().evaluate(async (n) => {
    const s = document.createElement('script')
    if (n) s.setAttribute('nonce', n)
    s.textContent = 'window.__probe = 1'
    document.body.append(s)
    await new Promise((r) => setTimeout(r, 200))
    return window.__probe === 1
  }, nonce)

  const ready = await until(async () => (await msgs()).includes('ready'), READY_MS)
  if (row.works) {
    const renders = ready && await until(async () => (await msgs()).includes('opened') && (await text()).includes(BOOK_TEXT))
    const forEpub = [...asked]
    let css = false, font = false
    if (renders) {
      await page.evaluate(() => window.__open('/fonts.epub', 'tsfonts.epub'))
      await until(async () => (await msgs()).filter((x) => x === 'opened').length === 2 && (await fontState())?.font === true)
      ;({ css = false, font = false } = (await fontState()) ?? {})
    }
    // A format reader runs as an inline script under the nonce page.mjs reads from document.currentScript:
    // here that is the external page script's (#1225), so a MOBI proves the nonce reaches it.
    const mobi = renders && await page.evaluate(() => window.__open('/book.mobi', 'tsformat.mobi')).then(() =>
      until(async () => (await msgs()).filter((x) => x === 'opened').length === 3 && (await text()).includes(MOBI_TEXT)))
    // #1204: pdf.js parses in a Worker made from a blob: URL in this document (worker-src blob:), and draws the JPEG 2000
    // image with OpenJPEG's wasm ('wasm-unsafe-eval'): the image's middle pixel is its red.
    const pdfDrawn = mobi && await page.evaluate(() => window.__open('/book.pdf', 'tsjpx.pdf')).then(() =>
      until(async () => (await msgs()).filter((x) => x === 'opened').length === 4 && (await Promise.all(blobFrames().map((f) => f.evaluate(() => {
        const c = document.querySelector('#canvas canvas')
        const d = c?.getContext('2d').getImageData(Math.round(c.width * 140 / 600), Math.round(c.height * 400 / 800), 1, 1).data
        return !!d && d[0] > 150 && d[1] < 80 && d[2] < 80 && !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx')
      }).catch(() => false)))).some(Boolean)))
    for (const v of violations) log.push(`    violation: ${v}`)
    check(log, ready && renders, `${row.id}: ready, opens, renders the book text`)
    check(log, forEpub.join() === 'serif', `${row.id}: an EPUB loads the chosen font's part and no other (${forEpub})`)
    check(log, css && font, `${row.id}: book CSS applied (${css}) and book font loaded (${font}) from blob:`)
    check(log, mobi, `${row.id}: a MOBI opens (its format reader runs under the page's nonce)`)
    check(log, pdfDrawn, `${row.id}: a PDF opens in a Worker and draws its text and JPEG 2000 image`)
    check(log, !violations.length, `${row.id}: no CSP violation`)
    check(log, !(await probe(null)), `${row.id}: the page's own CSP holds: an un-nonced script does not run`)
  } else {
    for (const v of violations) log.push(`    violation: ${v}`)
    check(log, !ready, `${row.id}: never sends ready (waited ${READY_MS / 1000} s)`)
    check(log, violations.some((v) => v.startsWith(row.refusedBy) || v.includes(`directive: "${row.refusedBy} `)), `${row.id}: refused by ${row.refusedBy}`)
    if (row.placeholderProbe) {
      const html = await reader().evaluate(() => document.documentElement.outerHTML)
      check(log, html.includes(`nonce-${FRAME_NONCE_PLACEHOLDER}`), `${row.id}: the document is the unfilled template`)
      check(log, !(await probe(FRAME_NONCE_PLACEHOLDER)), `${row.id}: a script carrying the placeholder as its nonce does not run`)
    }
  }
  await page.close()
  report.push(...log)
}

const browser = await chromium.launch()
try {
  // The nonce is the handler's, per response: two fetches, two 32-hex nonces.
  const nonceOf = async () => (await (await fetch(`${base}${READER_FRAME_PATH}`)).text()).match(/script-src 'nonce-([^']+)'/)?.[1]
  const [n1, n2] = [await nonceOf(), await nonceOf()]
  check(report, /^[0-9a-f]{32}$/.test(n1 ?? '') && n1 !== n2, `handler: a fresh nonce per response (${n1}, ${n2})`)
  const head = await fetch(`${base}${READER_FRAME_PATH}`, { method: 'HEAD' })
  check(report, Object.entries(READER_FRAME_HEADERS).every(([k, v]) => head.headers.get(k) === v), 'handler: sends every READER_FRAME_HEADERS header')
  const js = await fetch(`${base}${SCRIPT_PATH}`)
  check(report, Object.entries(READER_SCRIPT_HEADERS).every(([k, v]) => js.headers.get(k) === v) && (await js.text()) === SCRIPT,
    `handler: ${SCRIPT_PATH} is the page script, immutable, JS under nosniff`)
  check(report, (await fetch(`${base}/reader/page.0000000000000000.js`)).status === 404, 'handler: a stale script name is a 404')

  // nginx, as text (no nginx here): the shell location sends the frame headers and fills the placeholder with
  // $request_id; the script location takes this script's name and caches it as the handler does.
  const handlerNames = Object.keys(READER_FRAME_HEADERS).filter((k) => k !== 'Content-Type').sort().join()
  for (const { dir, frameLocation, scriptLocation } of nginxLocations) {
    const addHeader = (k, v) => frameLocation.includes(`add_header ${k} "${v}" always;`)
    const nginxNames = [...frameLocation.matchAll(/add_header (\S+) /g)].map((m) => m[1]).sort().join()
    check(report, Object.entries(READER_FRAME_HEADERS).every(([k, v]) => k === 'Content-Type' || addHeader(k, v))
      && nginxNames === handlerNames
      && /default_type text\/html;\s+charset utf-8;/.test(frameLocation), `nginx ${dir}: the frame location sends every READER_FRAME_HEADERS header`)
    check(report, frameLocation.includes(`sub_filter '${FRAME_NONCE_PLACEHOLDER}' $request_id;`) && frameLocation.includes('sub_filter_once off;'),
      `nginx ${dir}: the frame location fills every placeholder with $request_id`)
    check(report, !!scriptLocation && new RegExp(scriptLocation[1]).test(SCRIPT_PATH.replace(READER_DIR, dir)) && !/add_header/.test(scriptLocation[2])
      && scriptLocation[2].includes(`set $cache_immutable "${READER_SCRIPT_HEADERS['Cache-Control']}";`)
      && /default_type text\/javascript;\s+charset utf-8;\s+charset_types text\/javascript;/.test(scriptLocation[2]),
      `nginx ${dir}: the script location matches this script, immutable, JS utf-8, server-level headers (nosniff) kept`)
  }
  await Promise.all(ROWS.map((row) => runRow(browser, row)))
  await runLostParts(browser)
} finally {
  await browser.close()
  server.close()
}
console.log(report.join('\n'))
console.log(failures.length ? `\nFAIL: ${failures.length}\n  ${failures.join('\n  ')}` : '\nok: the shell + script work under the app CSP; srcdoc, header-less, foreign, unfilled, un-nonced and tampered do not')
process.exit(failures.length ? 1 : 0)
