#!/usr/bin/env node
// The sitemaps of the website: valid XML, each URL of sitemap.xml answers 200, each URL of sitemap-retired.xml (the
// retired catalog) answers 410, and robots.txt names the permanent one and blocks none of the URLs.
//
//   node tools/checks/check-sitemaps.mjs                         our nginx config over apps/web/dist, in Docker (CI)
//   node tools/checks/check-sitemaps.mjs https://textstack.app   the live site, after a deploy
//
// The SPA answers 200 for every path, so a 200 does not prove that a page exists: apps/web/src/sitemap.test.ts does.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE = 'https://textstack.app'
const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const fail = (why) => { throw new Error(why) }

/** Our nginx config in a container. The image is the one of apps/admin/Dockerfile. */
function startNginx() {
  const dist = join(ROOT, 'apps/web/dist')
  if (!existsSync(join(dist, 'index.html'))) fail('no apps/web/dist: run `pnpm -C apps/web build` first')
  const conf = readFileSync(join(ROOT, 'infra/nginx/textstack.conf'), 'utf8')
  const image = readFileSync(join(ROOT, 'apps/admin/Dockerfile'), 'utf8').match(/^FROM (nginx\S+)/m)[1]
  const file = join(mkdtempSync(join(tmpdir(), 'sitemaps-')), 'site.conf')
  // The last server (textstack.dev over TLS) needs certificates that are only on the server.
  const http = conf.replace(/\nserver \{\n\s+listen 443[\s\S]*$/, '\n')
  if (http === conf) fail('the TLS server of textstack.conf was not found')
  writeFileSync(file, http, { mode: 0o644 })
  const id = execFileSync('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::80', '-v', `${file}:/etc/nginx/conf.d/default.conf:ro`,
    '-v', `${dist}:${conf.match(/^\s*root (\S+\/web\/dist);/m)[1]}:ro`, image], { encoding: 'utf8' }).trim()
  const stop = () => execFileSync('docker', ['rm', '-f', id], { stdio: 'ignore' })
  try {
    return { base: `http://localhost:${execFileSync('docker', ['port', id, '80'], { encoding: 'utf8' }).trim().split(':').pop()}`, stop }
  } catch (e) { stop(); throw e }
}

const get = async (base, path) => {
  for (let tries = 1; ; tries++) {
    try { return await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15_000) }) }
    catch (e) { if (tries === 5) throw new Error(`${path}: ${e.cause?.message ?? e.message}`); await new Promise((r) => setTimeout(r, 500 * tries)) }
  }
}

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
