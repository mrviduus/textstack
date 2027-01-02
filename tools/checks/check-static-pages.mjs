#!/usr/bin/env node
// What a robot with no JavaScript reads on the landing page, About, Privacy and Terms: the title, the description, the
// canonical URL, one H1 and the main text. The text must be the text of the app (the locale files).
//
//   node tools/checks/check-static-pages.mjs                         our nginx config over apps/web/dist, in Docker (CI)
//   node tools/checks/check-static-pages.mjs https://textstack.app   the live site, after a deploy
import { readFileSync } from 'node:fs'
import { get, startNginx } from './nginx.mjs'

const json = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'))
const web = json('apps/web/src/locales/en.json')
const shared = json('packages/shared/src/i18n/en.json')
const { hero, demo } = web.home
const { about, privacy, terms } = shared

const PAGES = {
  '/en/': { title: hero.seoTitle, description: hero.seoDescription, h1: hero.title, text: [hero.description, hero.free, demo.heading, demo.intro] },
  '/en/about/': { title: about.seoTitle, description: about.seoDesc, h1: about.title, text: [about.intro, about.body1, about.mission2, about.openSource1, about.creator.bio1] },
  '/en/privacy/': { title: privacy.seoTitle, description: privacy.seoDesc, h1: privacy.title, text: [privacy.intro] },
  '/en/terms/': { title: terms.seoTitle, description: terms.seoDesc, h1: terms.title, text: [terms.acceptanceBody] },
}

const plain = (html) => html.replace(/<!--.*?-->/gs, '').replace(/<[^>]+>/g, ' ')
  .replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
const all = (html, re) => [...html.matchAll(re)].map((m) => plain(m[1]))

async function check(base, path, page) {
  const answer = await get(base, path)
  const html = await answer.text()
  const bad = []
  const same = (what, found, want) => { if (found.length !== 1 || found[0] !== want) bad.push(`${what}: ${JSON.stringify(found)}, not ${JSON.stringify(want)}`) }
  if (answer.status !== 200) bad.push(`status ${answer.status}`)
  same('title', all(html, /<title>([^<]*)<\/title>/g), page.title)
  same('og:title', all(html, /<meta property="og:title" content="([^"]*)"/g), page.title)
  same('description', all(html, /<meta name="description" content="([^"]*)"/g), page.description)
  same('og:description', all(html, /<meta property="og:description" content="([^"]*)"/g), page.description)
  if (page.h1) {
    same('canonical', all(html, /<link rel="canonical" href="([^"]*)"/g), `https://textstack.app${path}`)
    same('H1', all(html, /<h1[^>]*>(.*?)<\/h1>/gs), page.h1)
    const body = plain(html.slice(html.indexOf('<body>')))
    for (const t of page.text) if (!body.includes(plain(t))) bad.push(`no text ${JSON.stringify(t)}`)
  } else if (!html.includes('<div id="root"></div>')) bad.push('the page of another path has text of its own in #root')
  if (/<meta name="robots"[^>]*noindex/.test(html)) bad.push('noindex')
  const site = all(html, /<script type="application\/ld\+json">(.*?)<\/script>/gs).map((s) => JSON.parse(s)).find((d) => d['@type'] === 'WebSite')
  if (site?.name !== 'TextStack Reader' || site?.alternateName !== 'TextStack') bad.push(`WebSite names: ${site?.name}, ${site?.alternateName}`)
  if (bad.length) throw new Error(`${path}\n  ${bad.join('\n  ')}`)
  console.log(`✓ ${path}: ${page.h1 ?? 'the empty page of the app'}`)
}

const nginx = process.argv[2] ? null : startNginx()
const base = (process.argv[2] ?? nginx.base).replace(/\/$/, '')
try {
  for (const [path, page] of Object.entries(PAGES)) await check(base, path, page)
  // Every other path: the app's own index.html, with the head of the landing page and no text.
  await check(base, '/en/library/', { title: hero.seoTitle, description: hero.seoDescription })
} catch (e) {
  console.error(`✗ ${e.message}`)
  process.exitCode = 1
} finally {
  nginx?.stop()
}
