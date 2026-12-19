import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'

/**
 * Keys this catalogue carries that the web app does not render.
 *
 * A key counts as referenced when EITHER the exact dotted path appears quoted anywhere in the web app or here
 * (`t('a.b')` and key tables such as `PRIVACY_SECTIONS`), OR it matches one of the templates below.
 *
 * DYNAMIC is the complete set of `` t(`…${…}`) `` shapes in the web app, taken by grepping for them. Add a new
 * template without adding it here and this test calls live keys dead. Until 2026-11-30 the Expo app's literal
 * keys hid four missing templates (#1645): check the list when a key looks dead.
 */
const DYNAMIC = [
  /^contact\.reachOut\w+$/,
  /^terms\.use\w+$/,
  /^library\.(badge|sort|status)\.\w+$/,
  /^home\.comparison\.(competitors|features)\.\w+$/,
  /^home\.faq\.\w+\.[aq]$/,
  /^home\.features\.\w+\.(title|description)$/,
  /^changelog\.(area|kind)\.\w+$/,
  /^changelog\.move\.state\.\w+$/,
  /^vocabulary\.(stages|review|filters)\.\w+$/,
  /^profile\.vocabReminder\.\w+$/,
  /^library\.kindle\.errors\.\w+$/,
  // DeviceVerifyPage builds `${ns}.${suffix}` with ns chosen at runtime
  /^(deviceVerify|connectExtension)\./,
]

/**
 * Kept on purpose despite having no reference, `key: 'why'`. Empty today. Asserted by
 * EQUALITY, so a key that starts being used must also be removed from here — an
 * allowlist nobody prunes stops meaning anything.
 */
const KNOWN_UNREFERENCED: Record<string, string> = {}

const ROOTS = [
  resolve(__dirname, '..'),                                  // packages/shared/src
  resolve(__dirname, '../../../../apps/web/src'),
  resolve(__dirname, '../../../../apps/web/scripts'),
]

function read(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (['node_modules', 'dist', '__fixtures__', 'locales'].includes(entry)) continue
    const p = join(dir, entry)
    let isDir: boolean
    try { isDir = statSync(p).isDirectory() } catch { continue } // ios/Pods has broken symlinks
    if (isDir) read(p, out)
    else if (/\.(ts|tsx|js|mjs)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(p)
  }
  return out
}

const source = ROOTS.flatMap(d => read(d)).map(p => readFileSync(p, 'utf8')).join('\n')

type Node = Record<string, unknown>
const flatten = (n: Node, p = '', o: Record<string, unknown> = {}) => {
  for (const [k, v] of Object.entries(n)) {
    const q = p ? `${p}.${k}` : k
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) flatten(v as Node, q, o)
    else o[q] = v
  }
  return o
}

const catalog = flatten(JSON.parse(readFileSync(resolve(__dirname, 'en.json'), 'utf8')))

describe('shared catalogue has no orphans', () => {
  it('found the web app', () => {
    // A walk that silently returns nothing would make every key look dead and this
    // whole file pass for the worst possible reason.
    expect(source.length).toBeGreaterThan(500_000)
  })

  it('every key is reachable from one of the apps, or written down as deliberately not', () => {
    const unreferenced = Object.keys(catalog).filter(key => {
      if (["'", '"', '`'].some(q => source.includes(`${q}${key}${q}`))) return false
      return !DYNAMIC.some(rx => rx.test(key))
    })
    expect(unreferenced.sort()).toEqual(Object.keys(KNOWN_UNREFERENCED).sort())
  })
})
