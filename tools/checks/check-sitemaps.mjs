#!/usr/bin/env node
// The sitemaps of the website: valid XML, each URL of sitemap.xml answers 200, each URL of sitemap-retired.xml (the
// retired catalog) answers 410, and robots.txt names the permanent one and blocks none of the URLs.
//
//   node tools/checks/check-sitemaps.mjs                         our nginx config over apps/web/dist, in Docker (CI)
//   node tools/checks/check-sitemaps.mjs https://textstack.app   the live site, after a deploy
//
// The SPA answers 200 for every path, so a 200 does not prove that a page exists: apps/web/src/sitemap.test.ts does.
import { get, startNginx } from './nginx.mjs'

const SITE = 'https://textstack.app'
const fail = (why) => { throw new Error(why) }

const SITEMAP = /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n(?: {2}<url><loc>[^<>&\s]+<\/loc>(?:<lastmod>\d{4}-\d\d-\d\d<\/lastmod>)?<\/url>\n)+<\/urlset>\n$/

async function check(base, name, status, blocked) {
  const answer = await get(base, `/${name}`)
  const xml = await answer.text()
  if (answer.status !== 200 || !/\bxml\b/.test(answer.headers.get('content-type') ?? '')) fail(`/${name}: ${answer.status} ${answer.headers.get('content-type')}`)
  if (!SITEMAP.test(xml)) fail(`/${name} is not the XML of a sitemap`)
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  if (new Set(urls).size !== urls.length) fail(`/${name} has a URL two times`)
  const bad = []
  const queue = [...urls]
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let url; (url = queue.pop());) {
      if (!url.startsWith(`${SITE}/`)) { bad.push(`${url}: another site`); continue }
      const path = url.slice(SITE.length)
      const r = await get(base, path)
      await r.body?.cancel()
      if (r.status !== status) bad.push(`${path}: ${r.status}, not ${status}`)
      if (blocked.some((b) => b.test(path))) bad.push(`${path}: robots.txt blocks it, so a crawler never sees its answer`)
    }
  }))
  if (bad.length) fail(`/${name}: ${bad.length} bad of ${urls.length}\n  ${bad.slice(0, 20).join('\n  ')}`)
  console.log(`✓ /${name}: ${urls.length} URLs, each answers ${status}`)
}

const nginx = process.argv[2] ? null : startNginx()
const base = (process.argv[2] ?? nginx.base).replace(/\/$/, '')
try {
  const robots = await (await get(base, '/robots.txt')).text()
  const named = [...robots.matchAll(/^Sitemap: (.+)$/gm)].map((m) => m[1])
  if (named.join() !== `${SITE}/sitemap.xml`) fail(`robots.txt names these sitemaps: ${named.join(', ') || 'none'}`)
  const blocked = [...robots.matchAll(/^Disallow: (.+)$/gm)].map((m) => new RegExp('^' + m[1].split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')))
  await check(base, 'sitemap.xml', 200, blocked)
  // Temporary: goes away with the file (#2203).
  await check(base, 'sitemap-retired.xml', 410, blocked)
} catch (e) {
  console.error(`✗ ${e.message}`)
  process.exitCode = 1
} finally {
  nginx?.stop()
}
