// Writes dist/en/privacy/index.html and dist/en/terms/index.html: the SPA's index.html with the page's
// text already in #root, its title, description and canonical URL. A robot that runs no JavaScript (an
// app directory's review, a crawler) reads the policy. The app replaces the text when it mounts.
// The text comes from the real page components (src/legalStatic.tsx), so it cannot drift from the app.
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = `${root}dist`
const out = `${root}node_modules/.legal-static`

// One SSR bundle with every dependency inside: Node cannot load react-router-dom's CommonJS entry by name.
await build({
  root, logLevel: 'error',
  ssr: { noExternal: true },
  build: { ssr: 'src/legalStatic.tsx', outDir: out, emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'legal.mjs' } } },
})
const { render, PAGES } = await import(pathToFileURL(`${out}/legal.mjs`).href)

const escape = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const shell = readFileSync(`${dist}/index.html`, 'utf8')

for (const page of Object.keys(PAGES)) {
  const { title, description, body } = render(page)
  if (!body.includes('<h1')) throw new Error(`${page}: the page rendered no heading`)
  const url = `/en/${page}/`
  const steps = [
    [/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`],
    [/<meta name="description" content="[^"]*">/, `<meta name="description" content="${escape(description)}">`],
    [/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${escape(title)}" />`],
    [/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${escape(description)}" />`],
    ['</head>', `  <link rel="canonical" href="https://textstack.app${url}" />\n  </head>`],
    // email_off: Cloudflare must not rewrite the contact address into a link that needs a script.
    ['<div id="root"></div>', `<div id="root"><!--email_off-->${body}<!--email_on--></div>`],
  ]
  let html = shell
  for (const [from, to] of steps) {
    if (!html.match(from)) throw new Error(`${page}: index.html has no ${from}`)
    html = html.replace(from, () => to) // a function: a "$" in the text is not a replacement pattern
  }
  mkdirSync(`${dist}/en/${page}`, { recursive: true })
  writeFileSync(`${dist}/en/${page}/index.html`, html)
  console.log(`prerender-legal: dist/en/${page}/index.html`)
}
rmSync(out, { recursive: true, force: true })
