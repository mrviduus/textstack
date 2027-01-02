// The format check (#1128): the committed page, in Chromium under the Android host's origin (bookOriginRoute.mjs),
// opens one small book per format (fixtures.mjs writeFormatFixtures) and must answer as README "Formats" says, one
// story per row and bullet: each format reader runs only when its first book opens; EPUB, MOBI, FB2/FBZ (UTF-16 too),
// AZW3 and a combo (its KF8 half) open and draw; CBZ has no text features and saves and restores its page by name;
// a fraction-only position (#1187) restores without saving; an HTML clip opens only with the host's format, sanitized; PDF opens, pages, saves and resumes by `pdf-page` and
// never takes a CFI; `describe` reads every format's details and cover beside the open book; a DRM, damaged, entity-declaring or unknown file is refused, leaving the open book reading;
// a hostile PDF neither runs script nor leaves the file; a decompression bomb fails at the watchdog while the page answers
// (#1204: pdf.js in a Worker); a JPEG 2000 image draws (OpenJPEG's wasm); a PDF's outline comes after `opened` (#1557);
// an older WebView still reads a PDF or says why not; the reader's turn, into the next section too, is `cause` `turn` (#1333).
// #1350: CBZ, PDF and a pre-paginated EPUB bookmark the page on screen.
// A new highlight and a new saved word paint once (paint.mjs): only a browser has the animations.
// The reader's features (selection, search, highlights, bookmarks, chrome) are not this check's: their modules'
// unit tests and the web e2e cover them.
//
//   node --experimental-strip-types formats.check.mjs      (pnpm -C apps/web check:reader-formats)
import { randomBytes } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PAGE_URL, bookAt } from './bookOriginRoute.mjs'
import { bombPagePdf, bombPdf, fb2, underCapBombPagePdf, hostilePdf, pdf, writeAlignmentEpub, writeFormatFixtures } from './fixtures.mjs'
import { chromium, drive, hostPage as harnessPage } from './pageHarness.mjs'
import { readerAndroidPageHtml as readerPageHtml } from './readerPage.generated.ts'

const here = dirname(fileURLToPath(import.meta.url))
const TIMEOUT_MS = 15000

const failures = []
const check = (ok, what) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) failures.push(what) }

const dir = mkdtempSync(resolve(tmpdir(), 'ts-v2-formats-'))
const browser = await chromium.launch()
/** A page with the book origin routed to `dir`, as the Android interceptor serves it; host messages land in `got`. */
const hostPage = (got, opts) => harnessPage(browser, { dir, messages: got, ...opts })
try {
  writeFormatFixtures(dir)
  // #1932: a book whose cover is an image-only section (the e2e book of the Android and web scenarios).
  copyFileSync(resolve(here, '../../../apps/web/e2e/fixtures/frankenstein.epub'), resolve(dir, 'frankenstein.epub'))
  for (const f of ['tssynthetic-kf8.azw3', 'tssynthetic-combo.mobi']) copyFileSync(resolve(here, 'synthetic', f), resolve(dir, f))
  writeFileSync(resolve(dir, 'tsplain.txt'), 'plain text, no book')
  writeFileSync(resolve(dir, 'page.html'), readerPageHtml(randomBytes(18).toString('base64')))

  /**
   * An older WebView (S5 review), on pages of their own, after the main page: the APIs pdf.js 5.5 calls that
   * pdfPolyfills.mjs stands in for are deleted before the page runs, and a PDF still opens and draws; without
   * structuredClone too (not polyfillable) the open is refused with a clear message, never left hanging.
   * #1204: pdf.js's worker has globals of its own: each Worker the page makes runs the same deletions first.
   */
  const oldWebView = async (alsoClone) => {
    const got = []
    const old = await hostPage(got, { viewport: { width: 420, height: 760 } })
    await old.addInitScript((alsoClone) => {
      const strip = () => {
        for (const [o, k] of [[Map.prototype, 'getOrInsertComputed'], [Map.prototype, 'getOrInsert'], [WeakMap.prototype, 'getOrInsertComputed'],
          [WeakMap.prototype, 'getOrInsert'], [Promise, 'withResolvers'], [Promise, 'try'], [AbortSignal, 'any'], [Array.prototype, 'findLast'],
          [Uint8Array.prototype, 'toHex'], [Uint8Array.prototype, 'toBase64'], [Uint8Array, 'fromBase64'], [ArrayBuffer.prototype, 'transferToFixedLength'],
          [URL, 'parse'], [ReadableStream.prototype, Symbol.asyncIterator]]) delete o[k]
      }
      strip()
      if (alsoClone) delete window.structuredClone
      // The worker's script, read back from its blob: URL (connect-src blob:), behind the same deletions.
      const W = window.Worker
      window.Worker = function (url, options) {
        const x = new XMLHttpRequest()
        x.open('GET', url, false)
        x.send()
        window.__strippedWorkers = (window.__strippedWorkers ?? 0) + 1
        return new W(URL.createObjectURL(new Blob([`(${strip})();\n${x.responseText}`], { type: 'text/javascript' })), options)
      }
    }, alsoClone)
    await old.goto(PAGE_URL)
    await old.evaluate((u) => window.__fol.openUrl(u, 'tsformat.pdf'), bookAt('tsformat.pdf'))
    let answer = null
    for (const t0 = Date.now(); !answer && Date.now() - t0 < TIMEOUT_MS; await old.waitForTimeout(50)) answer = got.find((x) => x.type === 'opened' || x.type === 'open-failed')
    let drawn = false
    for (const t0 = Date.now(); !alsoClone && answer?.type === 'opened' && !drawn && Date.now() - t0 < TIMEOUT_MS; await old.waitForTimeout(100))
      for (const f of old.frames().filter((f) => f.url().startsWith('blob:'))) drawn ||= await f.evaluate(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx')).catch(() => false)
    const stripped = await old.evaluate(() => window.__strippedWorkers ?? 0)
    await old.close()
    return alsoClone
      ? () => check(answer?.type === 'open-failed' && /too old to read PDF/.test(answer.error), `old WebView: without structuredClone a PDF is refused with a clear message (${answer?.type ?? 'no answer'}: ${answer?.error})`)
      : () => check(answer?.type === 'opened' && drawn && stripped === 1, `old WebView: without the polyfilled APIs (page and worker) a PDF still opens and draws (${answer?.type ?? 'no answer'}${answer?.error ? `, ${answer.error}` : ''}, ${stripped} worker)`)
  }

  /**
   * #1204 (emulator): a phone's memory, on any machine. Each Worker the page makes runs behind a shim that refuses any
   * ArrayBuffer over 64 MiB with the error a phone gives ("Array buffer allocation failed"); then page 2's bomb (256 MiB as
   * its content, under pdf.js's decode cap, #1585) runs out of memory in pdf.js's decode, at the default silence. pdf.js ignores that in the page's drawing
   * and rejects the page's text: the worker answered, so no watchdog. The failed page must be the book stopped, never a
   * blank page nobody hears of, and nothing goes unhandled.
   */
  const lowMemory = async () => {
    const got = []
    const low = await hostPage(got, { viewport: { width: 420, height: 760 } })
    let errors = 0
    low.on('pageerror', () => errors++)
    await low.addInitScript(() => {
      const shim = () => {
        const refuse = (T) => new Proxy(T, { construct(t, args, nt) {
          if (typeof args[0] === 'number' && args[0] > 64 << 20) throw new RangeError('Array buffer allocation failed')
          return Reflect.construct(t, args, nt)
        } })
        self.ArrayBuffer = refuse(ArrayBuffer)
        self.Uint8Array = refuse(Uint8Array)
      }
      const W = window.Worker
      window.Worker = function (url, options) {
        const x = new XMLHttpRequest()
        x.open('GET', url, false)
        x.send()
        return new W(URL.createObjectURL(new Blob([`(${shim})();\n${x.responseText}`], { type: 'text/javascript' })), options)
      }
    })
    await low.goto(PAGE_URL)
    const { call: lowCall, waitFor: lowWait, open: lowOpen } = drive(low, got, TIMEOUT_MS)
    await lowWait(0, (x) => x.type === 'ready', 'ready')
    writeFileSync(resolve(dir, 'tsbombpage256.pdf'), underCapBombPagePdf())
    const opened = await lowOpen(bookAt('tsbombpage256.pdf'), 'tsbombpage256.pdf')
    const from = got.length
    lowCall('window.__fol.next()')
    const stopped = await lowWait(from, (x) => x.type === 'book-stopped', 'book-stopped (out of memory)').catch(() => null)
    await low.waitForTimeout(500) // an unhandled rejection after it has had its turn
    const logged = got.slice(from).filter((x) => x.type === 'log' && x.level === 'error').length
    await low.close()
    return () => check(opened.type === 'opened' && stopped?.key === opened.book?.sha256 && /could not be drawn: .*allocation failed/.test(stopped?.error) && !errors && !logged,
      `a page past a phone's memory says \`book-stopped\` with the reason, nothing unhandled (${opened.type}; ${stopped?.error ?? 'no notice'}; ${errors} page errors, ${logged} error logs)`)
  }

  const messages = []
  const page = await hostPage(messages, { viewport: { width: 420, height: 760 } })
  let pageErrors = 0
  page.on('pageerror', (e) => { pageErrors++; check(false, `pageerror: ${e.message}`) })
  // Every CSP violation in any frame of the page, as `directive blockedURI`.
  await page.addInitScript(() => addEventListener('securitypolicyviolation', (e) => (top.__violations ??= []).push(`${e.violatedDirective} ${e.blockedURI}`)))
  await page.goto(PAGE_URL)

  const { call, waitFor, shown, framesValue, open: openUrl } = drive(page, messages, TIMEOUT_MS)
  const loaded = () => call('Object.keys(window.__tsFormats).filter(k => !["serif", "sans", "dyslexic"].includes(k)).sort().join(",")')
  const storeFrom = (from, what) => waitFor(from, (x) => x.type === 'store', what).then((s) => JSON.parse(s.json)).catch(() => null)
  /** Opens `file`; resolves with `opened` or `open-failed`, after `restored` for an opened book. */
  const open = (file, stored = null, format = null) => openUrl(bookAt(file), file, stored, format)
  /** The text of the book `m` opened, in a frame made after its open (a stale one from the previous book never passes). */
  const showsText = (m) => shown(() => document.body?.innerText.includes('Paragraph 1. Sphinx'), m.stale)
  const turnSaves = async (what) => { const from = messages.length; call('window.__fol.next()'); return storeFrom(from, what) }
  /**
   * #1333: next() until the view is in section `index`, each turn made while a navigation is pending (asNav); the first
   * relocate there away from where the turn started (a same-place relocate is no move): its `cause` and `moved`. After
   * each next(), a marker posted on the host channel says every relocate of the turn has arrived (the channel keeps order).
   * The fork tags the reader's own turns, so the page never guesses `nav`.
   */
  const turnInto = async (index) => {
    for (let i = 0; i < 100; i++) {
      const from = messages.length
      const start = messages.findLast((x) => x.type === 'relocate')?.cfi
      call('window.__fol.__testHoldNav(5000)')
      await call('window.__fol.next()')
      await call(`window.ReactNativeWebView.postMessage('{"type":"turned"}')`)
      await waitFor(from, (x) => x.type === 'turned', 'the turn marker')
      const sent = messages.slice(from).filter((x) => x.type === 'relocate' && x.cfi !== start)
      if (!sent.length) return 'no move'
      const r = sent.find((x) => x.index === index)
      if (r) return `${r.cause}${r.moved ? ', moved' : ''}`
    }
    return 'never got there'
  }

  await waitFor(0, (m) => m.type === 'ready', 'ready')
  check(await loaded() === '', 'no format reader has run before a book opens')

  console.log('epub')
  let m = await open('tsformat.epub')
  check(m.type === 'opened' && m.format === 'epub' && m.textual === true && m.annotatable === true && m.title === 'TS EPUB', `opened as epub, textual, annotatable (${m.format}, ${m.title})`)
  check(await loaded() === '', 'an EPUB runs no format reader')
  call('window.__fol.flow("scrolled")')
  check(await call('document.querySelector("foliate-view").renderer.getAttribute("flow")') === 'scrolled', 'flow("scrolled") switches the live renderer')

  // The dots of the progress bar: the page says where marks stand; a sentence that stands two times has no place.
  const markIds = [1, 2, 3, 4].map((n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`)
  const placesFrom = messages.length
  await call(`window.__fol.placeMarks("aaaaaaaa-1111-4111-8111-111111111111", ${JSON.stringify([
    { id: markIds[0], cfi: 'epubcfi(/6/2!/4/4,/1:13,/1:19)' }, { id: markIds[1], word: 'Sphinx', sentence: 'Paragraph 1. Sphinx', chapterKey: null },
    { id: markIds[2], word: 'Sphinx', sentence: 'Sphinx', chapterKey: null }, { id: markIds[3], word: 'zebra', sentence: 'No zebra is here.', chapterKey: null },
  ])}, true)`)
  const placed = (await waitFor(placesFrom, (x) => x.type === 'mark-places', 'mark-places').catch(() => null))?.places ?? []
  check(placed.map((x) => x.id).join() === [markIds[0], markIds[1]].join() && placed.every((x) => x.index === 0 && x.fraction > 0 && x.fraction < 0.5 && x.at?.x > 0),
    `a mark by its CFI and a word by its sentence have a place; a repeated sentence and a lost one have none (${JSON.stringify(placed)})`)

  console.log('mobi')
  m = await open('tsformat.mobi')
  const tel = messages.slice(m.from).find((x) => x.type === 'telemetry')
  check(tel?.event === 'reader-flow' && tel.format === 'epub' && tel.mode === 'scrolled' && tel.switchedInFirst5Min === true, `the next open ends the EPUB's flow telemetry session, its switch counted: ${JSON.stringify(tel)}`)
  check(m.type === 'opened' && m.format === 'mobi' && m.textual && m.title === 'TS MOBI' && m.sections === 2, `opened as mobi, 2 sections (${m.format}, ${m.title}, ${m.sections}${m.error ? `, ${m.error}` : ''})`)
  check(await loaded() === 'mobi', 'the MOBI reader ran on the first MOBI, and only it')
  check(await showsText(m), 'its text is rendered')
  // #1333: the reader's turns are `turn`, a navigation pending or not; a section crossed moves the place (saved).
  let turn = await turnInto(0)
  check(turn === 'turn, moved', `scrolled flow: next() within a section is the reader's turn (${turn})`)
  turn = await turnInto(1)
  check(turn === 'turn, moved', `scrolled flow: next() into the next section is the reader's turn (${turn})`)
  await call('window.__fol.flow("paginated")')
  m = await open('tsformat.mobi')
  turn = await turnInto(1)
  check(turn === 'turn, moved', `paginated: next() into the next section is the reader's turn (${turn})`)
  // One-page sections: each next() crosses one, and its first relocate there is the turn, never the new section's re-layout.
  for (const flow of ['paginated', 'scrolled']) {
    await call(`window.__fol.flow("${flow}")`)
    m = await open('tsshort.epub')
    const turns = [await turnInto(1), await turnInto(2)]
    check(turns.every((t) => t === 'turn, moved'), `${flow}: next() into a short section, twice, is the reader's turn and moves the place (${turns.join('; ')})`)
  }
  call('window.__fol.flow("paginated")')

  console.log('fb2')
  for (const file of ['tsformat.fbz', 'tsutf16.fb2', 'tsformat.fb2']) {
    m = await open(file)
    check(m.type === 'opened' && m.format === 'fb2' && m.textual && m.title === 'TS FB2', `${file} opens as fb2 and draws (${m.format}, ${m.title}${m.error ? `, ${m.error}` : ''})`)
    check(await showsText(m), `${file}: its text is rendered`)
  }
  const fb2From = messages.length
  await call(`window.__fol.placeMarks("bbbbbbbb-1111-4111-8111-111111111111", [{ id: "${markIds[0]}", word: 'Sphinx', sentence: 'Paragraph 1. Sphinx', chapterKey: 'section-0' }], false)`)
  const inFb2 = (await waitFor(fb2From, (x) => x.type === 'mark-places', 'mark-places of an FB2').catch(() => null))?.places
  check(inFb2?.length === 1 && inFb2[0].index === 0, `a word of an FB2 has a place: its section's document is no promise (${JSON.stringify(inFb2)})`)
  check(await loaded() === 'fb2,mobi', 'the FB2 reader ran once, for FB2, FBZ and UTF-16 FB2')

  // A fraction-only position (a transitional server locator, #1187): restored by fraction, nothing saved until the
  // reader moves (opening the book does not rewrite the server's locator).
  console.log('fraction')
  m = await open('tsformat.fb2', JSON.stringify({ v: 1, book: m.book, highlights: [], position: { fraction: 0.9, at: 1 } }))
  check(m.restored.position === 'restored by fraction', `a fraction-only position is restored (${m.restored.position})`)
  check(!!(await waitFor(m.from, (x) => x.type === 'relocate' && x.index === 1 && x.fraction > 0.5, 'relocate near the end').catch(() => null)), 'and the view is past the start')
  await page.waitForTimeout(1500) // foliate relocates at the landing again after `restored`: none of it may save
  check(!messages.slice(m.from).some((x) => x.type === 'store'), 'restoring by fraction saves nothing')
  check((await turnSaves('a store after the reader moves'))?.position?.cfi?.startsWith('epubcfi('), 'the reader moving saves a CFI position')

  // #2085: the host reads the stored place after `opened`, so a fast reader turns a page first.
  console.log('a turn before the restore')
  const turnThenRestore = async (stored) => {
    const from = messages.length
    call(`window.__fol.openUrl(${JSON.stringify(bookAt('tsformat.fb2'))}, 'tsformat.fb2')`)
    const { book } = await waitFor(from, (x) => x.type === 'opened', 'opened')
    await call('window.__fol.next()')
    const turned = await waitFor(from, (x) => x.type === 'relocate' && x.cause === 'turn', 'the early turn')
    call(`window.__fol.restore(${JSON.stringify(stored && JSON.stringify({ v: 1, book, highlights: [], position: stored }))})`)
    const { position: restored } = await waitFor(from, (x) => x.type === 'restored', 'restored')
    await page.waitForTimeout(1500)
    return { turned, restored, stores: messages.slice(from).filter((x) => x.type === 'store').map((x) => JSON.parse(x.json).position?.cfi) }
  }
  let early = await turnThenRestore(null)
  check(early.stores.length === 1 && early.stores[0] === early.turned.cfi, `with no stored place, the place the reader turned to is saved once (${early.stores.length} saved)`)
  early = await turnThenRestore({ fraction: 0.9, at: 1 })
  check(early.stores.length === 0, `with a stored place, the restore moves the view there and nothing is saved over it (${early.stores.length} saved)`)
  early = await turnThenRestore({ cfi: early.turned.cfi, quote: 'words this book does not have', index: 0, fraction: 0.5, at: 1 })
  check(early.restored === 'quote mismatch, stayed at start' && early.stores.length === 0, `a stored place that does not land is not overwritten (${early.restored}; ${early.stores.length} saved)`)

  // KF8 (#1182), on the SYNTHETIC Calibre-made books in synthetic/ (kf8fixture.mjs): says nothing about real Kindle files.
  console.log('kf8 (synthetic)')
  m = await open('tssynthetic-kf8.azw3')
  check(m.type === 'opened' && m.format === 'mobi' && m.textual && m.title === 'TS Synthetic KF8' && m.sections === 3 && m.toc.map((t) => t.label).join() === 'Part One,Part Two,Part Three',
    `an AZW3 opens: 3 sections, its TOC (${m.title ?? m.error}, ${m.sections}, ${m.toc?.map((t) => t.label)})`)
  check(await shown(async () => {
    const [css, png, svg, mark] = [document.querySelector('link[rel=stylesheet]'), document.querySelector('img.plate'), document.querySelector('img.badge'), document.querySelector('p.mark')]
    const type = async (url) => (await (await fetch(url)).blob()).type
    return !!(css && png && svg && mark) && png.naturalWidth === 120 && svg.naturalWidth === 80 && getComputedStyle(mark).color === 'rgb(10, 120, 30)'
      && await type(css.href) === 'text/css' && await type(png.src) === 'image/png' && await type(svg.src) === 'image/svg+xml'
  }), 'its resources are typed (text/css, image/png, image/svg+xml): the CSS applies, the PNG and the SVG render')
  // Section 2 carries a refresh meta to section 1: stripped through the KF8 transformTarget, so its frame stays.
  call('window.__fol.goTo(1)')
  check(await shown(() => document.body?.innerText.includes('Copper gulls') && ![...document.querySelectorAll('meta[http-equiv]')].some((x) => /refresh/i.test(x.getAttribute('http-equiv')))), 'the refresh meta of a KF8 section is stripped')
  await page.waitForTimeout(600)
  check(await shown(() => document.body?.innerText.includes('Copper gulls')), 'and its section still shows after the refresh delay')
  m = await open('tssynthetic-combo.mobi')
  check(m.type === 'opened' && m.sections === 3 && await shown(() => { const p = document.querySelector('p.mark'); return !!p && getComputedStyle(p).color === 'rgb(10, 120, 30)' }),
    `a MOBI/KF8 combo reads its KF8 half, with its CSS (${m.sections ?? m.error})`)
  m = await open('tscombo.mobi')
  check(m.type === 'opened' && m.format === 'mobi' && m.title === 'TS COMBO' && await showsText(m), `a combo whose KF8 boundary holds no MOBI header reads its MOBI6 half (${m.title ?? m.error})`)

  console.log('cbz')
  m = await open('tsformat.cbz')
  check(m.type === 'opened' && m.format === 'cbz' && m.textual === false && m.annotatable === false && m.reflowable === false && m.sections === 2,
    `opened as cbz: no text features, fixed layout, 2 pages (${m.format}, ${m.textual}, ${m.reflowable}, ${m.sections}${m.error ? `, ${m.error}` : ''})`)
  check(await loaded() === 'cbz,fb2,mobi', 'the CBZ reader ran on the first CBZ')
  check(await shown(() => document.querySelector('img')?.naturalWidth === 60), 'its first page image is rendered')
  let from = messages.length
  call('window.__fol.highlightSelection()')
  check(!!(await waitFor(from, (x) => x.type === 'log' && /has no text/.test(x.msg), 'highlight refused').catch(() => null)), 'highlightSelection is refused on an image-only book')
  const stored = await turnSaves('a store after the page turn')
  check(stored?.position?.page === 'p02.png' && !('quote' in stored.position) && stored.position.cfi.startsWith('epubcfi('), `a page turn saves page 2 by its entry name, no quote (${JSON.stringify(stored?.position)})`)
  m = await open('tsformat.cbz', JSON.stringify(stored))
  check(m.restored.position === 'restored' && !!(await waitFor(m.from, (x) => x.type === 'relocate' && x.index === 1, 'relocate to page 2').catch(() => null)), `reopened, the saved page is restored (${m.restored.position})`)
  // #1350: a CBZ bookmark marks the page on screen; a turn to another page leaves it.
  check(m.bookmarkable === true, 'a CBZ is bookmarkable')
  from = messages.length
  call('window.__fol.addBookmark()')
  const cbzMarked = await storeFrom(from, 'a store after a CBZ bookmark')
  const cm = cbzMarked?.highlights.find((h) => h.color === 'bookmark')
  check(cm?.cfi === 'epubcfi(/6/4)' && cm.index === 1 && cm.selectedText === 'p. 2', `addBookmark on CBZ page 2 keeps its page, labelled "p. 2" (its contents are image names) (${JSON.stringify(cm)})`)
  from = messages.length
  call('window.__fol.prev()')
  check(!!(await waitFor(from, (x) => x.type === 'bookmark-list' && x.here === null && x.can === true, 'page 1 has none').catch(() => null)), 'on page 1 no bookmark is here, one can be made')
  // #1350: a pre-paginated EPUB keeps its text highlights and takes page bookmarks: its first page's, by its section CFI.
  m = await open('tsfixed.epub')
  from = messages.length
  call('window.__fol.addBookmark()')
  const fm = (await storeFrom(from, 'a store after a pre-paginated bookmark'))?.highlights.find((h) => h.color === 'bookmark')
  check(m.annotatable === true && m.bookmarkable === true && /^epubcfi\(\/6\/2(\[[^\]]*\])?\)$/.test(fm?.cfi) && fm.index === 0 && /(^| · )p\. 1$/.test(fm.selectedText),
    `a pre-paginated EPUB is annotatable and bookmarks its page (${m.annotatable}, ${JSON.stringify(fm)})`)
  // #1350 review: in a spread (landscape: pages 2 and 3 side by side), a host goTo to the other side gets no relocate;
  // "here" and a new bookmark follow the side it landed on, not the one foliate still calls current.
  await page.setViewportSize({ width: 1100, height: 700 })
  m = await open('tsfixed.epub')
  // The first store holding `n` bookmarks (a chosen goTo stores its position first).
  const spreadMarks = (n, what) => waitFor(from, (x) => x.type === 'store' && JSON.parse(x.json).highlights.filter((h) => h.color === 'bookmark').length === n, what)
    .then((x) => JSON.parse(x.json).highlights.filter((h) => h.color === 'bookmark'), () => [])
  from = messages.length
  await call('window.__fol.goTo(1, true)')
  await waitFor(from, (x) => x.type === 'relocate' && x.index === 1, 'relocate to page 2').catch(() => null)
  from = messages.length
  call('window.__fol.addBookmark()')
  const [two] = await spreadMarks(1, 'a bookmark on page 2')
  from = messages.length
  await call('window.__fol.goTo(2, true)')
  const sideHere = await waitFor(from, (x) => x.type === 'bookmark-list' && x.here === null && x.can === true, 'page 3: none here').catch(() => null)
  const sideRelocated = messages.slice(from).some((x) => x.type === 'relocate')
  from = messages.length
  call('window.__fol.addBookmark()')
  const both = await spreadMarks(2, 'a bookmark on page 3')
  check(two?.index === 1 && !sideRelocated && !!sideHere && both.map((h) => h.index).sort().join() === '1,2',
    `a goTo to the other side of the spread shown: none here, and a bookmark there is page 3's (relocated ${sideRelocated}; ${JSON.stringify(both.map((h) => h.index))})`)
  from = messages.length
  await call(`window.__fol.goTo(${JSON.stringify(two?.cfi)}, true)`)
  check(!!(await waitFor(from, (x) => x.type === 'bookmark-list' && x.here === two?.id, 'page 2 here again').catch(() => null)), 'and a jump back to page 2\'s bookmark makes it the one here')
  // A resize re-renders the side foliate calls current, with no relocate: "here" is that side's again.
  from = messages.length
  await call('window.__fol.goTo(2, true)')
  await waitFor(from, (x) => x.type === 'bookmark-list' && x.here === both.find((h) => h.index === 2)?.id, 'page 3 here').catch(() => null)
  const current = await call('document.querySelector("foliate-view").lastLocation.section.current')
  from = messages.length
  await page.setViewportSize({ width: 1000, height: 700 })
  const resized = await waitFor(from, (x) => x.type === 'bookmark-list', 'bookmark-list after a resize').catch(() => null)
  check(current === 1 && resized?.here === two?.id, `after a resize, here is the bookmark of the side foliate calls current again (page ${current + 1}: ${resized?.here === two?.id})`)
  await page.setViewportSize({ width: 420, height: 760 })
  m = await open('tsupper.cbz')
  check(m.type === 'opened' && m.sections === 2, `a CBZ with upper-case extensions keeps every page (${m.sections ?? m.error})`)
  call('window.__fol.next()')
  check(await shown(async () => {
    const img = document.querySelector('img')
    return img?.naturalWidth === 60 && (await (await fetch(img.src)).blob()).type === 'image/svg+xml'
  }), 'its SVG page is rendered as an image (typed image/svg+xml)')

  // An HTML clip (owner decision 5): never by bytes, only with the host's format; one sanitized section.
  console.log('html clip')
  const pw = '(top.__pwned=1)'
  const clipText = Array.from({ length: 3 }, (_, i) => `<p>Paragraph ${i + 1}. Sphinx of black quartz, judge my vow.</p>`).join('')
  writeFileSync(resolve(dir, 'tsclip.html'), `<!doctype html><title>TS CLIP</title><div id="readability-page-1"><h1>Chapter One</h1>${clipText}<script>${pw}</script><img src="x" onerror="${pw}">`
    + `<a href="javascript:${pw}">j</a><svg onload="${pw}"></svg><iframe srcdoc="<script>${pw}</script>"></iframe><form action="https://evil.tst"><input name="p"></form></div>`)
  m = await open('tsclip.html')
  check(m.type === 'open-failed' && /not a book this reader opens/.test(m.error), `a clip without the host's format is refused (${m.error})`)
  m = await open('tsclip.html', null, 'html')
  check(m.type === 'opened' && m.format === 'html' && m.textual && m.annotatable && m.sections === 1 && m.title === 'TS CLIP' && await showsText(m),
    `with the host's format it opens as html, one section, and draws (${m.format}, ${m.sections}, ${m.title}${m.error ? `, ${m.error}` : ''})`)
  check(await shown(() => !document.querySelector('script,iframe,svg,form,input,[onerror],[onload],a[href^="javascript"]'), m.stale)
    && !(await Promise.all(page.frames().map((fr) => fr.evaluate(() => !!top.__pwned).catch(() => false)))).some(Boolean),
  'its section holds no script, frame, svg, form, handler or javascript: link, and no clip script ran')

  console.log('pdf')
  const violations = () => call('window.__violations ?? []')
  const before = (await violations()).length
  m = await open('tsformat.pdf')
  check(m.type === 'opened' && m.format === 'pdf' && m.textual === true && m.annotatable === false && m.reflowable === false && m.sections === 5 && m.title === 'TS PDF',
    `opened as pdf: 5 pages, fixed layout, textual, not annotatable (${m.format}, ${m.sections}, ${m.annotatable}${m.error ? `, ${m.error}` : ''})`)
  check((await loaded()).split(',').includes('pdf'), 'the PDF reader ran on the first PDF')
  check(await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx')), 'page 1 is drawn with a text layer')
  // #1203: foliate's fixed layout re-renders a PDF page on every resize; the layers are replaced, never added to.
  const layers = () => framesValue(() => document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx')
    && `${document.querySelectorAll('.textLayer').length}/${document.querySelectorAll('.annotationLayer').length}/${document.querySelectorAll('.textLayer span').length}`)
  const layersBefore = await layers()
  await page.setViewportSize({ width: 400, height: 740 })
  await page.waitForTimeout(1000)
  await page.setViewportSize({ width: 420, height: 760 })
  await page.waitForTimeout(1000)
  const layersAfter = await layers()
  check(layersBefore?.startsWith('1/1/') && layersAfter === layersBefore, `a resize re-renders page 1 without adding a layer or a span (text/annotation/spans ${layersBefore} → ${layersAfter})`)
  from = messages.length
  call('window.__fol.highlightSelection()')
  await waitFor(from, (x) => x.type === 'log' && /no highlights on a PDF yet/.test(x.msg), 'pdf highlight refused').catch(() => null)
  check(messages.slice(from).some((x) => x.type === 'log' && /no highlights on a PDF yet/.test(x.msg)) && !messages.slice(from).some((x) => x.type === 'store'), 'highlightSelection is refused on a PDF, nothing stored')
  const pdfStored = await turnSaves('a store after a PDF page turn')
  check(pdfStored?.position?.page === 2 && !('cfi' in pdfStored.position) && !('quote' in pdfStored.position), `a page turn saves { page: 2 }, no CFI, no quote (${JSON.stringify(pdfStored?.position)})`)
  m = await open('tsformat.pdf', JSON.stringify(pdfStored))
  check(m.restored.position === 'restored' && !!(await waitFor(m.from, (x) => x.type === 'relocate' && x.index === 1, 'relocate to page 2').catch(() => null)), `reopened, the saved page is restored (${m.restored.position})`)
  // Drawn before the next open: an open over a page still rendering cancels it (pdf.js rejects, a page error).
  check(await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 2. Sphinx')), 'and page 2 is drawn')
  m = await open('tsformat.pdf', JSON.stringify({ ...pdfStored, position: { cfi: 'epubcfi(/6/4)', quote: 'Page 2', index: 1, fraction: 0.4, at: 1 } }))
  check(m.restored.position === 'wrong position kind, stayed at start', `a CFI position on a PDF is not applied (${m.restored.position})`)
  // #1203: a Named action or a ResetForm link (pdf.js asks the link service for getAnchorUrl) loses no link on its page.
  writeFileSync(resolve(dir, 'tslinks.pdf'), pdf(1, { title: 'TS LINKS', annots: [[
    '<< /Type /Annot /Subtype /Link /Rect [40 700 560 720] /Border [0 0 0] /A << /S /URI /URI (https://example.tst/a) >> >>',
    '<< /Type /Annot /Subtype /Link /Rect [40 660 560 680] /Border [0 0 0] /A << /S /Named /N /NextPage >> >>',
    '<< /Type /Annot /Subtype /Link /Rect [40 620 560 640] /Border [0 0 0] /A << /S /ResetForm >> >>',
  ]] }))
  m = await open('tslinks.pdf')
  check(m.type === 'opened' && await shown(() => document.querySelectorAll('.annotationLayer section a').length === 3
    && !!document.querySelector('.annotationLayer a[href="https://example.tst/a"]'), m.stale), 'a page with a Named action and a ResetForm link draws all three of its links')
  // #1203, #1557: the last four visited pages are kept; a page's blob: URL is revoked once its frame has loaded it (never
  // by the eviction, which could beat a frame still loading), and the page is rebuilt on a revisit.
  m = await open('tsformat.pdf')
  await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx'), m.stale)
  const pageUrl = () => page.frames().find((f) => f.url().startsWith('blob:') && !m.stale.has(f))?.url()
  const first = pageUrl()
  for (let i = 2; i <= 5; i++) {
    const at = messages.length
    await call('window.__fol.next()')
    await waitFor(at, (x) => x.type === 'relocate' && x.index === i - 1, `relocate to page ${i}`).catch(() => null)
  }
  await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 5. Sphinx'), m.stale)
  const fetches = (url) => call(`fetch(${JSON.stringify(url)}).then(() => true, () => false)`)
  const last = pageUrl()
  check(!!first && first !== last && !(await fetches(last)) && !(await fetches(first)), `after five pages, page 1's and page 5's blob: URLs are revoked, each once its frame loaded it (${!!first}, ${first !== last})`)
  await call('document.querySelector("foliate-view").goTo(0)')
  check(await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx'), m.stale), 'and page 1 is rebuilt and drawn on a revisit')
  // #1557: a jump over more than four pages while pages still load (each goTo unawaited): every page shown loads its document,
  // the last one asked for is drawn.
  writeFileSync(resolve(dir, 'tsjump.pdf'), pdf(12, { title: 'TS JUMP' }))
  m = await open('tsjump.pdf')
  await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx'), m.stale)
  const errorsBefore = pageErrors
  await call('{ const v = document.querySelector("foliate-view"); for (let i = 1; i < 12; i++) v.goTo(i) }')
  check(await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 12. Sphinx'), m.stale) && pageErrors === errorsBefore,
    `a jump over 11 pages while they load draws the last one, no page error (${pageErrors - errorsBefore})`)
  // #1932: a jump back to an image-only cover by its CFI (the bottom bar's Back): foliate sends no relocate there by
  // itself; the page goes to the section's start, so the host sees the place (page 1). (A cover has no text: no
  // position is saved there, as before.)
  m = await open('frankenstein.epub')
  // #1940: opened after a PDF, an EPUB is marked as itself: no PDF theme rule takes its pages.
  check(await page.evaluate(() => document.documentElement.dataset.format) === 'epub', `an EPUB after a PDF is marked epub (${await page.evaluate(() => document.documentElement.dataset.format)})`)
  const coverCfi = messages.slice(m.from).filter((x) => x.type === 'relocate' && x.index === 0).at(-1)?.cfi
  from = messages.length
  await call('window.__fol.goTo({ fraction: 0.5 }, true)')
  const middle = await waitFor(from, (x) => x.type === 'relocate' && x.index > 5, 'the middle of the book').catch(() => null)
  from = messages.length
  // #1933: with the host's id, the page answers whether the jump landed.
  await call(`window.__fol.goTo(${JSON.stringify(coverCfi)}, true, 'jump-1')`)
  const onCover = await waitFor(from, (x) => x.type === 'relocate' && x.index === 0, 'a relocate on the cover').catch(() => null)
  const answer = await waitFor(from, (x) => x.type === 'goto-landed', 'the jump landed').catch(() => null)
  check(!!coverCfi && !!middle && onCover?.page === 1 && onCover.cause === 'nav' && answer?.id === 'jump-1' && answer.ok === true,
    `back to an image-only cover by its CFI relocates there and the jump says it landed (cover ${!!coverCfi}, middle ${middle?.index}, page ${onCover?.page}, ${onCover?.cause}, ${JSON.stringify(answer)})`)
  from = messages.length
  await call(`window.__fol.goTo('epubcfi(/6/9999!/4/2)', true, 'jump-2')`)
  const notLanded = await waitFor(from, (x) => x.type === 'goto-landed', 'a refused jump').catch(() => null)
  check(notLanded?.id === 'jump-2' && notLanded.ok === false, `a jump to no place says it did not land (${JSON.stringify(notLanded)})`)
  // #1557: the outline is read after `opened` and comes as `toc`, with the entry of the place on screen.
  m = await open('tsoutline.pdf')
  const tocMsg = await waitFor(m.from, (x) => x.type === 'toc', 'the outline').catch(() => null)
  const openedAt = messages.indexOf(messages.slice(m.from).find((x) => x.type === 'opened'))
  check(m.toc?.length === 0 && !!tocMsg && messages.indexOf(tocMsg) > openedAt && JSON.stringify(tocMsg.toc) === JSON.stringify([{ label: 'Start', href: tocMsg.toc[0]?.href, depth: 0 }, { label: 'Four', href: tocMsg.toc[1]?.href, depth: 0 }]) && tocMsg.tocIndex === 0 && tocMsg.key === m.book.sha256,
    `a PDF's outline arrives after \`opened\` (opened.toc ${m.toc?.length}, then ${JSON.stringify(tocMsg)})`)
  from = messages.length
  await call('window.__fol.goTo({ page: 4 })')
  const onFour = await waitFor(from, (x) => x.type === 'relocate' && x.index === 3, 'relocate to page 4').catch(() => null)
  check(onFour?.tocIndex === 1, `and the place's entry follows it (page 4: ${onFour?.tocIndex})`)
  // #1921: a PDF's zoom. Fit width is never smaller than the whole page (larger on a wide window); a step in is a quarter more;
  // Ctrl + = in the page zooms the book; a turn at a zoom taller than the screen scrolls the page first, no relocate.
  // #1940: a PDF says its format on <html>: the page's theme rules (carrier.mjs) take its frame, a reflowable book's never.
  check(await page.evaluate(() => document.documentElement.dataset.format) === 'pdf', 'a PDF marks its format for its page in the theme')
  const zoomTo = async (expr) => { const at = messages.length; await call(expr); return waitFor(at, (x) => x.type === 'zoom', `zoom after ${expr}`).catch(() => null) }
  const fitPage = await zoomTo('window.__fol.zoom("fit-page")')
  const fitWidth = await zoomTo('window.__fol.zoom("fit-width")')
  const stepIn = await zoomTo('window.__fol.zoom("in")')
  const keyIn = await zoomTo('document.dispatchEvent(new KeyboardEvent("keydown", { key: "=", ctrlKey: true, cancelable: true }))')
  check(fitPage?.zoom === 'fit-page' && fitWidth?.zoom === 'fit-width' && fitWidth.percent >= fitPage.percent
    && Math.abs(stepIn?.percent - fitWidth.percent * 1.25) <= 1 && keyIn?.percent > stepIn.percent,
    `a PDF zooms: whole page ${fitPage?.percent}%, width ${fitWidth?.percent}%, in ${stepIn?.percent}%, Ctrl + = ${keyIn?.percent}%`)
  from = messages.length
  await call('window.__fol.next()')
  const scrolledTop = await page.evaluate(() => document.querySelector('foliate-view')?.renderer?.scrollTop ?? 0)
  await new Promise((r) => setTimeout(r, 300))
  check(scrolledTop > 0 && !messages.slice(from).some((x) => x.type === 'relocate'), `a turn on a zoomed page scrolls it first, no relocate (scrollTop ${scrolledTop})`)
  await zoomTo('window.__fol.zoom("fit-page")')
  // #1350: a PDF bookmark marks the page on screen (page 4, from the check above), labelled by its outline entry and page, once per page; it is found
  // again on reopen and a jump to its CFI (its page's section) lands on that page.
  check(m.bookmarkable === true, 'a PDF is bookmarkable')
  let at = messages.length
  call('window.__fol.addBookmark()')
  const marked = await storeFrom(at, 'a store after a PDF bookmark')
  const pm = marked?.highlights.find((h) => h.color === 'bookmark')
  check(marked?.highlights.length === 1 && pm?.cfi === 'epubcfi(/6/8)' && pm.index === 3 && pm.selectedText === 'Four · p. 4',
    `addBookmark on PDF page 4 keeps its page, labelled "Four · p. 4" (${JSON.stringify(pm)})`)
  const pdfList = await waitFor(at, (x) => x.type === 'bookmark-list' && x.here === pm?.id, 'bookmark-list after a PDF bookmark').catch(() => null)
  check(pdfList?.bookmarks?.[0]?.text === 'Four · p. 4', 'the bookmark list has it, here')
  at = messages.length
  call('window.__fol.addBookmark()')
  check(!!(await waitFor(at, (x) => x.type === 'log' && /this page is bookmarked/.test(x.msg), 'second bookmark refused').catch(() => null)), 'a second bookmark on the same PDF page is refused')
  m = await open('tsoutline.pdf', JSON.stringify({ ...marked, position: null }))
  check(m.restored?.highlights?.[0]?.status === 'restored' && await call('window.__fol.placedBookmarks()') === 1, `reopened, the PDF bookmark is found (${JSON.stringify(m.restored?.highlights)})`)
  at = messages.length
  call(`window.__fol.goTo(${JSON.stringify(pm?.cfi)}, true)`)
  check(!!(await waitFor(at, (x) => x.type === 'relocate' && x.index === 3, 'relocate to the bookmark').catch(() => null))
    && !!(await waitFor(at, (x) => x.type === 'bookmark-list' && x.here === pm?.id, 'here after the jump').catch(() => null)), 'a jump to the PDF bookmark lands on its page, where it is here')
  // #1557 review: a newer open that fails leaves this book on screen; a host that dropped its `toc` meanwhile (the newer
  // open in flight) takes it back, so the page says it again after the `open-failed`.
  const refused = await open('tsplain.txt')
  const again = messages.slice(refused.from).findIndex((x) => x.type === 'toc' && x.key === tocMsg?.key)
  check(refused.type === 'open-failed' && again > messages.slice(refused.from).findIndex((x) => x.type === 'open-failed'),
    `after a newer open fails, the book still on screen says its \`toc\` again (${refused.type}, at ${again})`)
  // #1204: a JPEG 2000 image is drawn (OpenJPEG's wasm, carried in the page, compiled under 'wasm-unsafe-eval').
  check(!(await loaded()).split(',').includes('pdfwasm'), 'no wasm chunk has run for a PDF without a JPEG 2000 image')
  m = await open('tsjpx.pdf')
  const red = async () => {
    for (const t0 = Date.now(); Date.now() - t0 < TIMEOUT_MS; await page.waitForTimeout(100)) {
      const px = await framesValue(() => {
        const c = document.querySelector('#canvas canvas')
        if (!c) return null
        // The image's middle: 200×200 pt at (40, 300) from the bottom-left of a 600×800 pt page.
        const d = c.getContext('2d').getImageData(Math.round(c.width * 140 / 600), Math.round(c.height * 400 / 800), 1, 1).data
        return d[0] > 150 && d[1] < 80 && d[2] < 80 ? [...d].join(',') : null
      })
      if (px) return px
    }
    return null
  }
  const jpxPixel = await red()
  check(m.type === 'opened' && !!jpxPixel, `a PDF's JPEG 2000 image is drawn (${m.type}${m.error ? `, ${m.error}` : ''}; pixel ${jpxPixel})`)
  check((await loaded()).split(',').includes('pdfwasm'), 'the wasm chunk ran for it')
  check(!(await loaded()).split(',').includes('pdfcmaps'), 'no cMap chunk has run for a Latin PDF')
  m = await open('tscjk.pdf')
  check(m.type === 'opened' && await shown(() => document.querySelector('.textLayer')?.textContent.includes('中文')), `a CJK PDF on a predefined cMap opens and draws its text (${m.type})`)
  check((await loaded()).split(',').includes('pdfcmaps'), 'the cMap chunk ran for it')
  const seen = (await violations()).slice(before)
  check(seen.length === 0, `no CSP violation while reading a PDF (${seen.join('; ')})`)

  // #1426: `describe` reads each format's details and cover from a file of its own while a book is open, and never
  // touches that book; then the book on screen.
  console.log('describe')
  const described = async (id, url) => {
    const at = messages.length
    await call(`window.__fol.describe(${JSON.stringify(id)}, ${JSON.stringify(url)})`)
    const d = await waitFor(at, (x) => x.type === 'described' && x.id === id, `${id} described`)
    return { ...d, disturbed: messages.slice(at).some((x) => ['opened', 'open-failed', 'selection-cleared', 'lightbox'].includes(x.type)) }
  }
  const jpeg = (c) => typeof c === 'string' && c.startsWith('data:image/jpeg;base64,') && c.length <= 1.5 * 1024 * 1024
  for (const [file, title, author, cover] of [['tsformat.epub', 'TS EPUB', 'Ada Writer, Bo Second', true], ['tsformat.mobi', 'TS MOBI', '', false],
    ['tsformat.fb2', 'TS FB2', 'Test Author', false], ['tsformat.cbz', '', '', true], ['tsformat.pdf', 'TS PDF', null, true]]) {
    const d = await described(file, bookAt(file))
    check(!d.error && d.meta?.title === title && (author === null || d.meta.author === author) && (cover ? jpeg(d.cover) : d.cover === null) && !d.disturbed,
      `${file} is described: "${d.meta?.title}" by "${d.meta?.author}", cover ${d.cover ? `${d.cover.slice(0, 23)}… ${d.cover.length} chars` : 'none'}${d.error ? `, ${d.error}` : ''}`)
    // ADR-033 P3: the contents the server keeps, keyed by chapters.mjs, where each starts on the progress scale; a PDF
    // with no outline has none (a fixed layout's pages are no chapters).
    const toc = Array.isArray(d.toc) ? d.toc : []
    check((file === 'tsformat.pdf' ? toc.length === 0 : toc.length > 0) && toc.every((e, i) => /^(toc|section)-\d+$/.test(e.key) && e.title && e.fraction >= 0 && e.fraction <= 1 && (i === 0 || e.fraction >= toc[i - 1].fraction)),
      `${file}'s contents for the server: ${toc.length}, ${JSON.stringify(toc.slice(0, 3))}`)
    if (file === 'tsformat.epub') check(d.meta?.lang === 'en' && d.meta.description === 'A small book.', `its language is the primary subtag, its HTML description text (${d.meta?.lang}, ${d.meta?.description})`)
  }
  const outlined = await described('outline', bookAt('tsoutline.pdf'))
  check(JSON.stringify(outlined.toc) === JSON.stringify([{ key: 'toc-0', title: 'Start', depth: 0, fraction: 0, section: 0 }, { key: 'toc-1', title: 'Four', depth: 0, fraction: 0.6, section: 3 }]),
    `a PDF's outline is its contents, each entry where its page starts (${JSON.stringify(outlined.toc)})`)
  const bad = await described('bad', bookAt('tsplain.txt'))
  check(bad.meta === null && bad.cover === null && /not a book this reader opens/.test(bad.error) && !bad.disturbed, `a file that is no book is described with an error (${bad.error})`)
  const onScreen = await described('screen', null)
  check(!onScreen.error && onScreen.meta?.title === 'TS CJK' && jpeg(onScreen.cover) && !onScreen.disturbed, `without a url the book on screen is described, its first page the cover (${onScreen.meta?.title ?? onScreen.error})`)

  // A refusal is decided before the open book is torn down: it keeps reading, saving and its telemetry session.
  console.log('refused')
  m = await open('tsformat.epub')
  const alive = messages.length
  const azw3 = readFileSync(resolve(dir, 'tssynthetic-kf8.azw3'))
  const r0 = azw3.readUInt32BE(78)
  const patched = (write) => { const b = Buffer.from(azw3); write(b); return b }
  writeFileSync(resolve(dir, 'tsdrm.azw3'), patched((b) => b.writeUInt16BE(2, r0 + 12)))
  writeFileSync(resolve(dir, 'tsdamaged.azw3'), patched((b) => b.writeUInt32BE(1, r0 + 252)))
  for (const [file, error] of [['tsdrm.mobi', /DRM/], ['tsdrm.azw3', /DRM/], ['tsdamaged.azw3', /truncated or damaged/], ['tskf8.mobi', /truncated or damaged/], ['tsplain.txt', /not a book this reader opens/], ['tslocked.pdf', /password-protected/]]) {
    const r = await open(file)
    check(r.type === 'open-failed' && error.test(r.error), `${file} is refused: ${r.error}`)
  }
  // Entities, nested (billion laughs), flat (a ×30k one hangs the page) or external: refused before the XML parser.
  const lol = ['<!ENTITY l0 "lol">', ...Array.from({ length: 9 }, (_, i) => `<!ENTITY l${i + 1} "${`&l${i};`.repeat(10)}">`)].join('')
  writeFileSync(resolve(dir, 'tsbomb.fb2'), fb2('TS bomb', '<section><p>&l9;</p></section>', `<!DOCTYPE FictionBook [${lol}]>`))
  writeFileSync(resolve(dir, 'tsflat.fb2'), fb2('TS flat', `<section><p>${'&e;'.repeat(30000)}</p></section>`, `<!DOCTYPE FictionBook [<!ENTITY e "${'x'.repeat(800)}">]>`))
  writeFileSync(resolve(dir, 'tsxxe.fb2'), fb2('TS xxe', '<section><p>&x;</p></section>', '<!DOCTYPE FictionBook [<!ENTITY x SYSTEM "file:///etc/passwd">]>'))
  for (const file of ['tsbomb.fb2', 'tsflat.fb2', 'tsxxe.fb2']) {
    const r = await open(file).catch((e) => ({ type: 'hung', error: e.message }))
    check(r.type === 'open-failed' && /custom entities/.test(r.error), `${file} is refused before parsing: ${r.error}`)
  }
  check(!!(await turnSaves('a store after the refusals')), 'the EPUB open before the refusals still turns and saves')
  check(!messages.slice(alive).some((x) => x.type === 'telemetry'), 'and its telemetry session was not ended by them')

  console.log('pdf hostile')
  // The logging host, routed over https like the page (an http one is stopped by mixed content before the CSP or
  // any link handling could be tested). The control shows it answers a document without this page's CSP.
  const hits = []
  const evil = 'https://evil.tst:44443'
  const log = (r) => { hits.push(new URL(r.request().url()).pathname); return r.fulfill({ body: '' }) }
  await page.context().route(`${evil}/**`, log) // the context: a window a link opened is caught too
  const control = await browser.newPage()
  await control.route(`${evil}/**`, log)
  await control.evaluate((u) => fetch(u, { mode: 'no-cors' }).catch(() => {}), `${evil}/control`)
  await control.close()
  check(hits.includes('/control'), `control: the logging host is reachable (${hits.join(', ')})`)
  hits.length = 0
  writeFileSync(resolve(dir, 'tshostile.pdf'), hostilePdf(evil))
  m = await open('tshostile.pdf')
  check(m.type === 'opened' && m.format === 'pdf', `the hostile PDF opens (${m.type}${m.error ? `, ${m.error}` : ''})`)
  check(await shown(() => document.querySelectorAll('.annotationLayer section').length === 5), 'its five link annotations are drawn')
  let links = []
  for (const f of page.frames().filter((f) => f.url().startsWith('blob:'))) {
    const at = await f.evaluate(() => getComputedStyle(frameElement.parentElement).display === 'none' ? [] : [...document.querySelectorAll('.annotationLayer section')].map((s) => {
      const r = s.getBoundingClientRect(), fr = frameElement.getBoundingClientRect()
      return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2 }
    })).catch(() => [])
    if (at.length) links = at
  }
  from = messages.length
  for (const l of links) { await page.mouse.click(l.x, l.y); await page.waitForTimeout(200) }
  await page.waitForTimeout(1000) // a script or a navigation the clicks started has had its turn
  const pwned = (await Promise.all(page.frames().map((fr) => fr.evaluate(() => !!window.__pwned).catch(() => false)))).some(Boolean)
  check(links.length === 5 && !pwned, `no PDF script ran (OpenAction, JavaScript link, javascript: URI; ${links.length} links clicked)`)
  check(hits.length === 0, `nothing reached the logging server (${hits.join(', ')})`)
  check(page.frames().every((fr) => (fr.url() === PAGE_URL || /^(blob:|about:blank)/.test(fr.url()))), `no frame left the book (${page.frames().map((fr) => fr.url().slice(0, 30)).join(', ')})`)
  // pdf.js turns a GoToR whose file is an http URL into that URL: handed to the host's allowlist like any http link
  // in an EPUB. The Launch and script ones never.
  const handed = messages.slice(from).filter((x) => x.type === 'openLink').map((x) => x.href)
  check(handed.length === 2 && handed[0].startsWith(`${evil}/gotor.pdf`) && handed[1] === `${evil}/uri`, `only the two http links are handed to the host, never followed (${handed.join(', ')})`)

  // The page's next Workers (pdf.js's, page.mjs `pdfWorker`) drop the messages `deaf` (source of a predicate on pdf.js's
  // message) names, so a worker goes silent on cue, on any machine; `hear()` puts the page's own Worker back.
  const deafTo = (deaf) => page.evaluate((deaf) => {
    const W = (window.__Worker ??= Worker)
    window.Worker = function (url, options) {
      const x = new XMLHttpRequest()
      x.open('GET', url, false)
      x.send()
      const prefix = `(() => { const deaf = ${deaf}, add = self.addEventListener
        self.addEventListener = function (t, f, o) { return add.call(this, t, t === 'message' ? (e) => { if (!deaf(e.data)) f.call(this, e) } : f, o) } })();\n`
      return new W(URL.createObjectURL(new Blob([prefix + x.responseText], { type: 'text/javascript' })), options)
    }
  }, deaf)
  const hear = () => call('window.Worker = window.__Worker ?? Worker')
  const ticking = () => call('window.__gap = 0; window.__tick = performance.now(); window.__ticker = setInterval(() => { const t = performance.now(); window.__gap = Math.max(window.__gap, t - window.__tick); window.__tick = t }, 20)')
  const ticked = () => call('clearInterval(window.__ticker), Math.round(window.__gap)')

  // #1204: pdf.js parses in a Worker: a load it never answers (a decompression bomb did, before #1585's cap) keeps that
  // worker silent, not the page; past the watchdog's silence (shortened here, PDF_SILENCE_MS by default) the worker is
  // terminated and the open fails, the book on screen still reading.
  console.log('pdf bomb')
  m = await open('tsformat.pdf')
  await call('window.__fol.__testPdfSilence(1000)')
  await deafTo('(d) => d?.action === "GetDocRequest"')
  await ticking()
  const silentAt = Date.now()
  const silent = await open('tsformat.pdf')
  const silentMs = Date.now() - silentAt
  const gap = await ticked()
  await hear()
  await call('window.__fol.__testPdfSilence(0)')
  check(silent.type === 'open-failed' && /took too long/.test(silent.error) && silentMs < 1000 + 5000, `a load the worker never answers fails at the watchdog's silence (${silent.type}: ${silent.error}, ${silentMs} ms)`)
  check(!messages.slice(silent.from).some((x) => x.type === 'book-stopped'), 'a failed open says `open-failed` only, never `book-stopped`')
  check(gap < 500, `and the page answers all the while (longest gap between 20 ms ticks: ${gap} ms)`)
  check(!!(await turnSaves('a store after the silent load')), 'the PDF open before it still turns and saves')
  // #1585: a bomb (1 GiB of XMP in 2 KB) stops at pdf.js's decode cap (384 MiB, fork patch), at the default silence:
  // pdf.js skips the metadata and the PDF opens.
  writeFileSync(resolve(dir, 'tsbomb.pdf'), bombPdf())
  const bomb = await open('tsbomb.pdf')
  check(bomb.type === 'opened' && !messages.slice(bomb.from).some((x) => x.type === 'book-stopped'), `a bomb in the metadata stops at the decode cap, the PDF opens without it (${bomb.type}${bomb.error ? `: ${bomb.error}` : ''})`)
  m = await open('tsformat.pdf')
  // Drawn before the next open (an open over a page still rendering cancels it: a page error).
  check(m.type === 'opened' && await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx'), m.stale), `a PDF opens and draws after it (${m.type})`)
  // #1204 review: a page that never finishes drawing after `opened` (page 2, its drawing and text never answered) leaves
  // the worker silent: the watchdog (PDF_SILENCE_MS; shortened here) terminates it and the hosts are told, `book-stopped`.
  await call('window.__fol.__testPdfSilence(1000)')
  await deafTo('(d) => (d?.action === "GetOperatorList" || d?.action === "GetTextContent") && d.data?.pageIndex === 1')
  m = await open('tsformat.pdf')
  await ticking()
  from = messages.length
  const turnAt = Date.now()
  call('window.__fol.next()')
  const stopped = await waitFor(from, (x) => x.type === 'book-stopped', 'book-stopped').catch(() => null)
  const stoppedMs = Date.now() - turnAt
  const pageGap = await ticked()
  await hear()
  await call('window.__fol.__testPdfSilence(0)')
  check(m.type === 'opened' && stopped?.key === m.book.sha256 && /took too long/.test(stopped?.error) && stoppedMs < 1000 + 5000,
    `a page that never finishes after \`opened\` says \`book-stopped\` for its book (${m.type}; ${JSON.stringify(stopped)}, ${stoppedMs} ms)`)
  check(pageGap < 500 && messages.slice(from).filter((x) => x.type === 'book-stopped').length === 1, `once, and the page answers all the while (longest gap: ${pageGap} ms)`)
  // #1585: the bomb as page 2's content, at the default silence: its inflate stops at the decode cap, as a phone's memory
  // would only GBs later (Android kills the WebView first), and the book is stopped with the reason.
  writeFileSync(resolve(dir, 'tsbombpage.pdf'), bombPagePdf())
  m = await open('tsbombpage.pdf')
  from = messages.length
  call('window.__fol.next()')
  const capped = await waitFor(from, (x) => x.type === 'book-stopped', 'book-stopped (cap)').catch(() => null)
  check(m.type === 'opened' && capped?.key === m.book.sha256 && /could not be drawn: .*decodes past 384 MiB/.test(capped?.error),
    `a page bomb stops at the decode cap: \`book-stopped\` with the reason (${m.type}; ${capped?.error ?? 'no notice'})`)
  m = await open('tsformat.pdf')
  check(m.type === 'opened' && await shown(() => !!document.querySelector('.textLayer')?.textContent.includes('Page 1. Sphinx'), m.stale), `the next PDF opens and draws (${m.type})`)

  console.log('alignment')
  writeAlignmentEpub(resolve(dir, 'tsalignment.epub'))
  await call('window.__fol.settings({textAlign:"center"})')
  m = await open('tsalignment.epub')
  const hasAlignment = async (expected, chapter) => {
    for (const t0 = Date.now(); Date.now() - t0 < TIMEOUT_MS; await page.waitForTimeout(100)) {
      for (const f of page.frames().filter((f) => f.url().startsWith('blob:'))) {
        if (await f.evaluate(({ expected, chapter }) => {
          if (document.querySelector('h1')?.textContent !== `Alignment ${chapter}`) return false
          return ['plain', 'class', 'inline', 'div'].every((id) => {
            const el = document.getElementById(id)
            return el && getComputedStyle(el).textAlign === expected[id]
          })
        }, { expected, chapter }).catch(() => false)) return true
      }
    }
    return false
  }
  const uniform = (value) => Object.fromEntries(['plain', 'class', 'inline', 'div'].map((id) => [id, value]))
  check(await hasAlignment(uniform('center'), 1), 'chosen centre applies on first load, over publisher classes, inline !important and div text')
  for (const [textAlign, css] of [['left', 'start'], ['justify', 'justify'], ['center', 'center']]) {
    await call(`window.__fol.settings(${JSON.stringify({ textAlign })})`)
    check(await hasAlignment(uniform(css), 1), `live alignment: ${textAlign} wins over publisher CSS`)
  }
  await call('document.querySelector("foliate-view").goTo(1)')
  check(await hasAlignment(uniform('center'), 2), 'chosen alignment applies when the next chapter loads')
  await call('window.__fol.settings({textAlign:"book"})')
  check(await hasAlignment({ plain: 'start', class: 'justify', inline: 'right', div: 'justify' }, 2), 'book mode restores publisher class and inline alignment')

  console.log('saved quotations')
  const selectPlain = () => shown(() => {
    const p = document.getElementById('plain')
    if (!p || document.querySelector('h1')?.textContent !== 'Alignment 2') return false
    const range = document.createRange()
    range.selectNodeContents(p)
    const selection = document.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    return true
  })
  await selectPlain()
  from = messages.length
  await call('window.__fol.saveQuotation()')
  const quoted = await storeFrom(from, 'saved quotation')
  const quotation = quoted?.highlights.find(h => h.color === 'quote')
  check(quotation?.selectedText === 'Plain paragraph.', 'a selection is saved intact as an anchored quotation')
  const noPaint = () => call('document.querySelector("foliate-view").renderer.getContents().every(c => !c.overlayer.element.querySelector("g"))')
  check(await noPaint(), 'saving a quotation does not paint a highlight')
  await selectPlain()
  from = messages.length
  await call('window.__fol.saveQuotation()')
  const sameQuote = await waitFor(from, x => x.type === 'highlighted', 'same quotation reused')
  check(sameQuote.id === quotation?.id, 'saving the same range again reuses its quotation')
  await open('tsalignment.epub', JSON.stringify(quoted))
  await call('document.querySelector("foliate-view").goTo(1)')
  check(await noPaint(), 'restored quotations remain unpainted')
  // ADR-036: a friend's highlight is framed, opens with a tap, and is never the reader's own.
  const FRIEND_ID = '99999999-9999-4999-8999-999999999999'
  const theirs = { ...quotation, id: FRIEND_ID, color: 'green' }
  const frames = () => call('document.querySelector("foliate-view").renderer.getContents().reduce((n, c) => n + c.overlayer.element.querySelectorAll("rect").length, 0)')
  from = messages.length
  await call(`window.__fol.friendHighlights(${JSON.stringify([theirs, { ...theirs, id: '88888888-8888-4888-8888-888888888888', selectedText: 'not here', cfi: quotation?.cfi }])})`)
  check(await frames() === 1, "a friend's highlight is framed; one whose text is not there is not drawn")
  await shown(() => {
    const p = document.getElementById('plain')
    if (!p || document.querySelector('h1')?.textContent !== 'Alignment 2') return false
    document.getSelection().removeAllRanges()
    const range = document.createRange()
    range.selectNodeContents(p)
    const { left, top, height } = range.getClientRects()[0]
    p.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: left + 5, clientY: top + height / 2 }))
    return true
  })
  const friendTap = await waitFor(from, x => x.type === 'highlight-tap', "a tap on a friend's highlight").catch(() => null)
  check(friendTap?.id === FRIEND_ID, "a tap on a friend's highlight says which one")
  check(!messages.slice(from).some(x => (x.type === 'store' || x.type === 'highlight-list') && JSON.stringify(x).includes(FRIEND_ID)), "a friend's highlight is never stored nor listed as the reader's own")
  await call('window.__fol.friendHighlights([])')
  check(await noPaint(), "a friend's highlights go when they are turned off")
  await call(`window.__fol.goTo(${JSON.stringify(quotation?.cfi)}, true)`)
  const beforeBookmark = messages.length
  await call('window.__fol.addBookmark()')
  const bookmarkedQuote = JSON.parse((await waitFor(beforeBookmark,
    x => x.type === 'store' && JSON.parse(x.json).highlights.some(h => h.color === 'bookmark'),
    'bookmark at a quotation')).json)
  const bookmark = bookmarkedQuote?.highlights.find(h => h.color === 'bookmark')
  check(bookmarkedQuote?.highlights.filter(h => h.color === 'bookmark').length === 1
    && bookmarkedQuote?.highlights.filter(h => h.color === 'quote').length === 1,
  'a quotation does not block a separate bookmark at the same location')
  // #1354: `bookmark-list` carries its list only when the list changed or the view has not sent it yet.
  const added = await waitFor(beforeBookmark, x => x.type === 'bookmark-list' && x.here === bookmark?.id, 'bookmark-list after addBookmark')
  const turnFrom = messages.length
  // (The bookmark starts the last chapter: a turn back leaves it.)
  await call('window.__fol.prev()')
  const turned = await waitFor(turnFrom, x => x.type === 'bookmark-list', 'bookmark-list after a turn').catch(() => null)
  check(Array.isArray(added.bookmarks) && turned && !('bookmarks' in turned) && turned.here === null,
    `a turn sends here/can without the unchanged list (${JSON.stringify(turned)})`)
  if (bookmark) {
    const reopened = await open('tsalignment.epub', JSON.stringify(bookmarkedQuote))
    const firstList = messages.slice(reopened.from).find(x => x.type === 'bookmark-list')
    check(Array.isArray(firstList?.bookmarks), 'a new view sends the bookmark list again')
    check(await call('window.__fol.placedBookmarks()') === 1, 'restoring a quotation does not increase the bookmark count')
    const removeFrom = messages.length
    await call(`window.__fol.removeBookmark(${JSON.stringify(bookmark.id)})`)
    await storeFrom(removeFrom, 'removed bookmark beside quotation')
  }
  from = messages.length
  await call(`window.__fol.removeHighlight(${JSON.stringify(quotation?.id)})`)
  const removedQuote = JSON.parse((await waitFor(from,
    x => x.type === 'store' && !JSON.parse(x.json).highlights.some(h => h.id === quotation?.id),
    'removed quotation')).json)
  check(removedQuote && !removedQuote.highlights.some(h => h.id === quotation?.id), 'a saved quotation can be removed and persisted')

  // What the reader makes paints once; each redraw after it (font, section load, colour) is still.
  console.log('paint')
  /** The rects painting now, in the section on screen. Each is finished, so the next count starts from none. */
  const painting = () => call(`document.querySelector("foliate-view").renderer.getContents().flatMap((c) => [...c.overlayer.element.querySelectorAll("rect")])
    .flatMap((r) => r.getAnimations().map((a) => a.finish())).length`)
  const select = async (start, end) => {
    const from = messages.length
    await shown(`(() => {
      const p = document.getElementById('plain')
      if (!p || document.querySelector('h1')?.textContent !== 'Alignment 2') return false
      const range = document.createRange()
      range.setStart(p.firstChild, ${start})
      range.setEnd(p.firstChild, ${end})
      document.getSelection().removeAllRanges()
      document.getSelection().addRange(range)
      return true
    })()`)
    return waitFor(from, (x) => x.type === 'selection', 'selection')
  }
  const highlight = async () => {
    const from = messages.length
    await call('window.__fol.highlightSelection("yellow")')
    const made = await waitFor(from, (x) => x.type === 'highlighted', 'highlighted')
    await page.waitForFunction(() => document.querySelector('foliate-view').renderer.getContents().some((c) => c.overlayer.element.querySelector('rect')))
    return made
  }
  await open('tsalignment.epub')
  await call('document.querySelector("foliate-view").goTo(1)')
  await select(0, 5)
  const painted = await highlight()
  check(await painting() === 1, 'a new highlight paints')
  await call('window.__fol.settings({ fontSize: 24 })')
  await page.waitForTimeout(400)
  check(await painting() === 0, 'a new font size does not paint it again')
  await call(`window.__fol.recolorHighlight(${JSON.stringify(painted.id)}, "green")`)
  await page.waitForTimeout(50)
  check(await painting() === 0, 'nor does a new colour')
  await call('document.querySelector("foliate-view").goTo(0)')
  await call('document.querySelector("foliate-view").goTo(1)')
  await page.waitForTimeout(50)
  check(await painting() === 0, 'nor does coming back to its chapter')
  await call(`window.__fol.removeHighlight(${JSON.stringify(painted.id)})`)
  await select(6, 15)
  await call('window.__fol.markWords([{ word: "paragraph", stage: 0, gloss: null }], false)')
  const marks = await call('window.__fol.markedWords()')
  check(marks > 1 && await painting() === 1, `a word saved from its selection draws its underline, its other ${marks - 1} only appear`)
  await call('window.__fol.markWords([{ word: "paragraph", stage: 2, gloss: null }], false)')
  check(await painting() === 0, 'a new stage does not draw it again')
  await call('window.__fol.markWords([], false)')
  await call('window.__fol.markWords([{ word: "paragraph", stage: 0, gloss: null }], false)')
  check(await painting() === 0, 'nor does a word that comes from a sync')
  await call('window.__fol.markWords([], false)')
  await call('window.__fol.clearSelection()')
  await select(6, 15)
  await call('window.__fol.markWords([{ word: "paragraph", stage: 0, gloss: "абзац" }], true)')
  await page.waitForTimeout(60)
  check(await painting() === 1, 'the room that its translation takes draws the section again: the underline still draws')
  await call('window.__fol.markWords([], false)')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await select(0, 5)
  await highlight()
  check(await painting() === 0, 'with reduced motion a new highlight only appears')
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  console.log('offline reader fonts')
  for (const [fontFamily, name] of [['serif', 'TextStack'], ['serif', 'Literata'], ['sans', 'TextStack Source Sans 3'], ['dyslexic', 'TextStack OpenDyslexic']]) {
    await call(`window.__fol.settings(${JSON.stringify({ fontFamily })})`)
    let loadedFont = false
    for (const f of page.frames().filter((f) => f.url().startsWith('blob:'))) {
      loadedFont ||= await f.evaluate(async ({ name, fontFamily }) => {
        if (document.querySelector('h1')?.textContent !== 'Alignment 2') return false
        if (!['plain', 'class', 'inline', 'div'].every((id) => getComputedStyle(document.getElementById(id)).fontFamily.includes(name))) return false
        for (const face of fontFamily === 'dyslexic' ? ['400'] : ['400', '700', 'italic 400', 'italic 700']) {
          const loaded = await document.fonts.load(`${face} 20px "${name}"`)
          if (loaded.length !== 1 || loaded[0].status !== 'loaded') return false
        }
        return true
      }, { name, fontFamily }).catch(() => false)
    }
    check(loadedFont, `${name}: embedded faces load and beat publisher text fonts without network access`)
  }

  for (const alsoClone of [false, true]) (await oldWebView(alsoClone))()
  console.log('pdf low memory')
  ;(await lowMemory())()

  // Every page error, last so every block above is covered; refusals log theirs as `open: …`.
  for (const x of messages) if (x.type === 'log' && x.level === 'error' && !/^open: /.test(x.msg)) check(false, `page error: ${x.msg.split('\n')[0]}`)
} catch (e) {
  check(false, String(e?.message ?? e))
} finally {
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}

console.log(`\n[check:reader-formats] ${failures.length ? 'FAILED' : 'ok'}`)
process.exit(failures.length ? 1 : 0)
