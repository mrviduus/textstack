// Writes dist/en/index.html (the landing page) and dist/en/{about,privacy,terms}/index.html: the SPA's index.html with
// the page's text already in #root, its title, description and canonical URL. A robot that runs no JavaScript (an
// app directory's review, a crawler) reads the page. The app replaces the text when it mounts.
// The text comes from the real page components (src/staticPages.tsx), so it cannot drift from the app.
// dist/index.html stays empty: nginx serves it for every other path. tools/checks/check-static-pages.mjs checks the answers.
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = `${root}dist`
const out = `${root}node_modules/.static-pages`

// One SSR bundle with every dependency inside: Node cannot load react-router-dom's CommonJS entry by name.
await build({
  root, logLevel: 'error',
  ssr: { noExternal: true },
  build: { ssr: 'src/staticPages.tsx', outDir: out, emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'pages.mjs' } } },
})
const { render, PAGES } = await import(pathToFileURL(`${out}/pages.mjs`).href)

const escape = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** With JavaScript the page comes from the app at once: no flash of a page with no header. Without it, the text shows. */
const QUIET = '    <style>@media (scripting: enabled) { .static-page { display: none } }</style>\n'
const shell = readFileSync(`${dist}/index.html`, 'utf8')

for (const page of Object.keys(PAGES)) {
  const { title, description, body, quiet } = render(page)
  if (!body.includes('<h1')) throw new Error(`/en/${page}: the page rendered no heading`)
  const url = `/en/${page}`
  const steps = [
    [/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`],
    [/<meta name="description" content="[^"]*">/, `<meta name="description" content="${escape(description)}">`],
    [/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${escape(title)}" />`],
    [/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${escape(description)}" />`],
    ['</head>', `  <link rel="canonical" href="https://textstack.app${url}" />\n${quiet ? QUIET : ''}  </head>`],
    // email_off: Cloudflare must not rewrite the contact address into a link that needs a script.
    ['<div id="root"></div>', `<div id="root"><div class="static-page"><!--email_off-->${body}<!--email_on--></div></div>`],
  ]
  let html = shell
  for (const [from, to] of steps) {
    if (!html.match(from)) throw new Error(`${url}: index.html has no ${from}`)
    html = html.replace(from, () => to) // a function: a "$" in the text is not a replacement pattern
  }
  mkdirSync(`${dist}/en/${page}`, { recursive: true })
  writeFileSync(`${dist}/en/${page}index.html`, html)
  console.log(`prerender-pages: dist/en/${page}index.html`)
}
rmSync(out, { recursive: true, force: true })
