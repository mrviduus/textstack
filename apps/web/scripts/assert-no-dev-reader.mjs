// Fails the production build if the V2 reader is in dist/ other than as the production route ships it (#1225):
//   - dist/reader/ holds exactly the frame shell (frame.html), the content-hashed page script and its parts; the
//     shell names the page script with its SHA-384, the page script names each part with its own, and the shell carries the unfilled nonce placeholder (nginx fills it per
//     response; an unfilled shell runs nothing), never the page's own placeholder or page code;
//   - no other file carries the dev route (R5, #1037: main.tsx keeps it behind import.meta.env.DEV) or the
//     3.75 MB page code: the app's chunks only name /reader/frame.html.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { READER_DIR, READER_FRAME_PATH, READER_SCRIPT_PATH } from '../../../packages/reader/src/framePath.mjs'

const PLACEHOLDER = '%READER_FRAME_NONCE%' // frame.mjs FRAME_NONCE_PLACEHOLDER (not imported: it loads the page)
// The page's own nonce placeholder and its format readers (page code); the dev page (its file input, its route).
const LEAK = /__READER_NONCE__|__TS_FORMATS|ReaderDevPage|Pick EPUB|\\?\/dev\\?\/reader\b/
// The folder to check: dist/ (web), or the one given (`dist-android`, the shell's build).
const distName = process.argv[2] ?? 'dist'
const dist = new URL(`../${distName}`, import.meta.url).pathname
const readerDir = READER_DIR.slice(1, -1) // 'reader'
const problems = []

for (const f of readdirSync(dist, { recursive: true })) {
  if (f.startsWith(`${readerDir}/`) || !/\.(js|html)$/.test(f)) continue
  if (LEAK.test(readFileSync(join(dist, f), 'utf8'))) problems.push(`${f}: carries the dev route or the page code`)
}

const dir = join(dist, readerDir)
const files = existsSync(dir) ? readdirSync(dir, { recursive: true }).sort() : []
const scripts = files.filter((f) => READER_SCRIPT_PATH.test(`${READER_DIR}${f}`))
if (!scripts.length || files.length !== scripts.length + 1 || !files.includes('frame.html'))
  problems.push(`${readerDir}/ must hold frame.html and page.<hash>.js files only, holds: [${files.join(', ')}]`)
else {
  const shell = readFileSync(join(dist, READER_FRAME_PATH), 'utf8')
  const main = shell.match(/src="\/reader\/(page\.[0-9a-f]{16}\.js)" integrity=/)?.[1]
  if (shell.split(PLACEHOLDER).length - 1 !== 3) problems.push(`frame.html: the nonce placeholder must be in its CSP and both scripts`)
  if (LEAK.test(shell)) problems.push('frame.html: carries the page code or the page\'s own placeholder')
  const page = scripts.includes(main) ? readFileSync(join(dir, main), 'utf8') : ''
  if (!page) problems.push(`frame.html: names a page script that is not there (${main})`)
  for (const f of scripts) {
    const sha = createHash('sha384').update(readFileSync(join(dir, f))).digest()
    if (`page.${sha.toString('hex').slice(0, 16)}.js` !== f) problems.push(`${f}: its name is not its content hash`)
    const integrity = `sha384-${sha.toString('base64')}`
    const named = f === main ? shell.includes(`src="${READER_DIR}${f}" integrity="${integrity}"`) : page.includes(`"src":"${READER_DIR}${f}","integrity":"${integrity}"`)
    if (!named) problems.push(`${f}: ${f === main ? 'frame.html' : 'the page script'} does not name it with its integrity`)
  }
}

if (problems.length) {
  console.error(`[assert-no-dev-reader] the V2 reader in ${distName}/ is not what the production route ships:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`[assert-no-dev-reader] ${distName}/ has no dev route; ${readerDir}/ = frame.html + ${scripts.length} scripts.`)
