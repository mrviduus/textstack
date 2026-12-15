import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { initApi } from '../api/client'
import { syncTocIfMissing, tocForServer, type FileTocEntry } from './fileToc'

const API = 'http://api'
const entry = (key: string, depth: number, title = key): FileTocEntry => ({ key, title, depth, fraction: 0.5 })
const bytes = (toc: unknown) => new TextEncoder().encode(JSON.stringify(toc)).length

// ADR-033 P3: a huge contents list still reaches the server, its outline kept and its finest detail given up.
describe('fitting a TOC to the server', () => {
  it('aTocOverTheCap_LosesItsDeepestLevelFirst_ThenTheNext', () => {
    const toc = [entry('toc-0', 0), entry('toc-1', 1), entry('toc-2', 2), entry('toc-3', 2), entry('toc-4', 0)]
    const keys = (cap: number) => tocForServer(toc, cap).map((e) => e.key)
    expect(keys(bytes(toc))).toEqual(['toc-0', 'toc-1', 'toc-2', 'toc-3', 'toc-4'])
    expect(keys(bytes(toc) - 1)).toEqual(['toc-0', 'toc-1', 'toc-4'])
    expect(keys(bytes([toc[0], toc[1], toc[4]]) - 1)).toEqual(['toc-0', 'toc-4'])
  })

  it('fiveThousandTopLevelChapters_AreCutAtTheEnd_UnderTheCap', () => {
    const toc = Array.from({ length: 5000 }, (_, i) => entry(`toc-${i}`, 0, 'Ж'.repeat(60)))
    const fitted = tocForServer(toc)
    expect(bytes(fitted)).toBeLessThanOrEqual(256 * 1024)
    expect(fitted).toEqual(toc.slice(0, fitted.length))
    expect(bytes(toc.slice(0, fitted.length + 1))).toBeGreaterThan(256 * 1024)
  })

  it('whatTheServerRefuses_IsLeftOut', () => {
    expect(tocForServer([
      entry('toc-0', 9), { key: 'toc-0', title: 'twin', depth: 0, fraction: 0 }, { key: '', title: 'x', depth: 0, fraction: 0 },
      { key: 'toc-2', title: '  ', depth: 0, fraction: 0 }, { key: 'toc-3', title: 'x', depth: 0, fraction: 1.5 }, null,
    ])).toEqual([entry('toc-0', 6)])
    expect(tocForServer('nope')).toEqual([])
  })
})

/** The server: every PUT 204, or `fail` thrown. */
function server(fail?: Error, chapters: object[] = []) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url.replace(/^.*\/files\/f\d/, '')}`)
    if (fail) throw fail
    if (url.endsWith('/chapters')) return { ok: true, status: 200, text: async () => JSON.stringify({ items: chapters }) }
    return { ok: true, status: 204, text: async () => '' }
  }))
  return calls
}

describe('sending a TOC after an open', () => {
  beforeEach(() => initApi({ baseUrl: API, getAccessToken: async () => 't', onUnauthorized: async () => null }))
  afterEach(() => vi.unstubAllGlobals())
  const page = async () => [entry('toc-0', 0)]

  it('aFileWithNoServerToc_GetsItOnce_OneWithSections_Nothing', async () => {
    const calls = server(undefined, [{ chapterKey: 'toc-0', chapterNumber: 0, title: 'One', depth: 0, fraction: 0, section: 1 }])
    const toc = vi.fn(page)
    expect(await syncTocIfMissing('b1', 'f1', toc, false)).toBe(true)
    expect(await syncTocIfMissing('b1', 'f1', toc, true)).toBe(false)
    expect(await syncTocIfMissing('b1', 'f1', toc, undefined)).toBe(false)
    expect(toc).toHaveBeenCalledTimes(1)
    // Sent with its sections: not checked again.
    expect(calls).toEqual(['PUT /toc'])
  })

  it('aServerTocFromBeforeSections_SentAgain_CheckedOncePerFile', async () => {
    const calls = server(undefined, [{ chapterKey: 'toc-0', chapterNumber: 0, title: 'One', depth: 0, fraction: 0 }])
    const toc = vi.fn(async () => [{ ...entry('toc-0', 0), section: 1 }])
    expect(await syncTocIfMissing('b1', 'f2', toc, true)).toBe(true)
    expect(await syncTocIfMissing('b1', 'f2', toc, true)).toBe(false)
    expect(calls).toEqual(['GET /chapters', 'PUT /toc'])
  })

  it('tocForServer_KeepsAWholeSection_DropsABrokenOne', () => {
    expect(tocForServer([{ ...entry('a', 0), section: 2 }, { ...entry('b', 0), section: -1 }, { ...entry('c', 0), section: 1.5 }]))
      .toEqual([{ ...entry('a', 0), section: 2 }, entry('b', 0), entry('c', 0)])
  })

  it('anOfflineOrFailingServer_IsSwallowed', async () => {
    server(new TypeError('Failed to fetch'))
    await expect(syncTocIfMissing('b1', 'f1', page, false)).resolves.toBe(false)
  })
})

describe('tocForServer: text the server can store (#1909)', () => {
  it('tocForServer_ATitleWithANulAndALoneSurrogate_Cleaned', () => {
    const toc = tocForServer([{ key: 'toc-0', title: 'Chap\u0000ter \uD835 One', depth: 0, fraction: 0 }])
    expect(toc).toEqual([{ key: 'toc-0', title: 'Chapter � One', depth: 0, fraction: 0 }])
  })

  it('tocForServer_AWholeSurrogatePair_Kept', () => {
    expect(tocForServer([{ key: 'toc-0', title: 'Math 𝐀', depth: 0, fraction: 0 }])[0].title).toBe('Math 𝐀')
  })

  it('tocForServer_AKeyTheServerCannotStore_Skipped_NeverRewritten', () => {
    expect(tocForServer([{ key: 'toc\u00000', title: 'One', depth: 0, fraction: 0 }])).toEqual([])
  })

  it('tocForServer_ATitleOfOnlyNuls_Dropped', () => {
    expect(tocForServer([{ key: 'toc-0', title: '\u0000\u0000', depth: 0, fraction: 0 }])).toEqual([])
  })
})
