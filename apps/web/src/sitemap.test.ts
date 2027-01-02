import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (path: string) => readFileSync(join(__dirname, path), 'utf8')

/**
 * sitemap.xml has each page that a search engine may keep, and no other. The SPA answers 200 for every path, so the
 * check on nginx (tools/checks/check-sitemaps.mjs) cannot see a page that does not exist.
 */
it('sitemap_HasTheIndexablePagesOfTheApp_AndNoOther', () => {
  const app = read('App.tsx')
  const routes = [...app.matchAll(/<Route (?:path="([^":*]+)"|index) element=\{.*?<(\w+Page) \/>/g)].filter((m) => !m[1]?.startsWith('/'))
  const indexable = routes.filter(([, , page]) => {
    const source = read(`pages/${page}.tsx`)
    return source.includes('<SeoHead') && !/\bnoindex\b/.test(source)
  }).map(([, path]) => `https://textstack.app/en/${path ? `${path}/` : ''}`)
  const listed = [...read('../public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  expect(indexable).toContain('https://textstack.app/en/')
  expect(listed.sort()).toEqual(indexable.sort())
})
