import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({ APP_HEADERS: {}, freshAccessToken: vi.fn(async () => 'tok') }))
vi.mock('./deviceLibrary', () => ({ FILES_ROOT: 'v2', IMAGE_VERSIONS: 'v2:imageVersions' }))
// The device's files: a map of path → base64.
const files = new Map<string, string>()
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Filesystem: {
    stat: vi.fn(async ({ path }: { path: string }) => { if (!files.has(path)) throw new Error('does not exist') }),
    getUri: vi.fn(async ({ path }: { path: string }) => ({ uri: `file:///data/${path}` })),
    writeFile: vi.fn(async ({ path, data }: { path: string; data: string }) => { files.set(path, data) }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => { files.delete(path) }),
    rmdir: vi.fn(async () => { files.clear() }),
  },
}))
vi.mock('@textstack/shared', () => ({ syncApi: { coverUrl: (id: string, v: string) => `https://api/me/v2/books/${id}/cover?v=${v}` } }))
vi.mock('@capacitor/core', () => ({ Capacitor: { convertFileSrc: (uri: string) => uri.replace('file:///', 'https://localhost/_capacitor_file_/') } }))

import { clearImages, imageSrc, keptCoverUrl } from './imageSrc'

const png = () => new Response('png', { headers: { 'content-type': 'image/png' } })

describe('a cover on Android', () => {
  const createObjectURL = URL.createObjectURL
  const revokeObjectURL = URL.revokeObjectURL
  beforeEach(() => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:cover-${++n}`)
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    clearImages()
    files.clear()
    vi.unstubAllGlobals()
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
  })

  it('is fetched once with the bearer and shown from a blob URL', async () => {
    const fetchMock = vi.fn(async () => png())
    vi.stubGlobal('fetch', fetchMock)
    expect(await imageSrc('https://api/cover/1')).toBe('blob:cover-1')
    expect(await imageSrc('https://api/cover/1')).toBe('blob:cover-1')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('https://api/cover/1', expect.objectContaining({ headers: { Authorization: 'Bearer tok' } }))
  })

  it('is asked for again after a failed fetch', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(png()))
    expect(await imageSrc('https://api/cover/2')).toBeUndefined()
    await Promise.resolve()
    expect(await imageSrc('https://api/cover/2')).toBe('blob:cover-1')
  })

  it('has no src when the server refuses it, or answers with a page', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(new Response('<html>', { headers: { 'content-type': 'text/html' } })))
    expect(await imageSrc('https://api/cover/3')).toBeUndefined()
    expect(await imageSrc('https://api/cover/4')).toBeUndefined()
  })

  it('loads a big library a few covers at a time', async () => {
    let open = 0
    let most = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      most = Math.max(most, ++open)
      await new Promise((r) => setTimeout(r, 1))
      open--
      return png()
    }))
    const all = await Promise.all(Array.from({ length: 30 }, (_, i) => imageSrc(`https://api/big/${i}`)))
    expect(all.every(Boolean)).toBe(true)
    expect(most).toBeLessThanOrEqual(6)
  })

  it('leaves memory when the account changes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => png()))
    const first = await imageSrc('https://api/cover/5')
    clearImages()
    await Promise.resolve()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(first)
    expect(await imageSrc('https://api/cover/5')).not.toBe(first)
  })

  describe('kept on the device (#1857)', () => {
    const kept = (path: string) => `https://localhost/_capacitor_file_/data/v2/covers/${path}`
    /** The app starts again: memory is empty, the device keeps its files. */
    const restart = () => { const saved = new Map(files); const versions = localStorage.getItem('v2:imageVersions'); clearImages(); saved.forEach((v, k) => files.set(k, v)); localStorage.setItem('v2:imageVersions', versions!) }

    it('the same version shows from the device, with no network', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => png()))
      await imageSrc('https://api/books/7/cover?v=1')
      restart()
      const fetchMock = vi.fn(async () => { throw new TypeError('offline') })
      vi.stubGlobal('fetch', fetchMock)
      expect(await imageSrc('https://api/books/7/cover?v=1')).toBe(kept('api_books_7_cover'))
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('a new version: the kept one shows at once, the new one comes in the background for the next start', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => png()))
      await imageSrc('https://api/books/8/cover?v=1')
      restart()
      const fetchMock = vi.fn(async () => new Response('new', { headers: { 'content-type': 'image/png' } }))
      vi.stubGlobal('fetch', fetchMock)
      expect(await imageSrc('https://api/books/8/cover?v=2')).toBe(kept('api_books_8_cover'))
      await vi.waitFor(() => expect(JSON.parse(localStorage.getItem('v2:imageVersions')!)['api_books_8_cover']).toBe('https://api/books/8/cover?v=2'))
      expect(fetchMock).toHaveBeenCalledWith('https://api/books/8/cover?v=2', expect.anything())
      expect(files.get('v2/covers/api_books_8_cover')).toBe(btoa('new'))
    })

    it('a new version with no network: the old version shows', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => png()))
      await imageSrc('https://api/books/9/cover?v=1')
      restart()
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
      expect(await imageSrc('https://api/books/9/cover?v=2')).toBe(kept('api_books_9_cover'))
    })

    it('a fetch with no answer stops, so the queue goes on', async () => {
      vi.useFakeTimers()
      let signal: AbortSignal | undefined
      vi.stubGlobal('fetch', vi.fn((_: string, init: RequestInit) => {
        signal = init.signal!
        return new Promise<Response>((_, fail) => signal!.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError'))))
      }))
      const hung = imageSrc('https://api/books/11/cover?v=1')
      await vi.advanceTimersByTimeAsync(15_000)
      expect(await hung).toBeUndefined()
      expect(signal?.aborted).toBe(true)
      vi.useRealTimers()
    })

    it('an image the server no longer has (404) leaves the device', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => png()))
      await imageSrc('https://api/books/13/cover?v=1')
      restart()
      vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
      await imageSrc('https://api/books/13/cover?v=2')
      await vi.waitFor(() => expect(files.has('v2/covers/api_books_13_cover')).toBe(false))
      expect(await keptCoverUrl('13')).toBeNull()
    })

    it('a fetch of the previous account keeps nothing after the account changes', async () => {
      let answer!: (r: Response) => void
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => { answer = done })))
      const late = imageSrc('https://api/books/14/cover?v=1')
      await vi.waitFor(() => expect(answer).toBeDefined())
      clearImages()
      answer(png())
      await late
      expect(files.size).toBe(0)
      expect(await keptCoverUrl('14')).toBeNull()
    })

    it('gives an offline Library row the URL of the cover the device keeps', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => png()))
      await imageSrc('https://api/me/v2/books/12/cover?v=3')
      expect(await keptCoverUrl('12')).toBe('https://api/me/v2/books/12/cover?v=3')
      expect(await keptCoverUrl('1')).toBeNull()
    })

    it('shows offline when the app stopped before its list of versions was on disk (#1990)', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => png()))
      await imageSrc('https://api/me/v2/books/15/cover?v=1')
      restart()
      localStorage.removeItem('v2:imageVersions')
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
      const url = await keptCoverUrl('15')
      expect(url).toBe('https://api/me/v2/books/15/cover?v=')
      expect(await imageSrc(url!)).toBe('https://localhost/_capacitor_file_/data/v2/covers/api_me_v2_books_15_cover')
      // The Library lists the server's own URL, with the version (#2084).
      expect(await imageSrc('https://api/me/v2/books/15/cover?v=1')).toBe('https://localhost/_capacitor_file_/data/v2/covers/api_me_v2_books_15_cover')
      expect(await keptCoverUrl('16')).toBeNull()
    })

    it('leaves the device when the account changes', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => png()))
      await imageSrc('https://api/books/10/cover?v=1')
      clearImages()
      await Promise.resolve()
      expect(files.size).toBe(0)
      expect(localStorage.getItem('v2:imageVersions')).toBeNull()
    })
  })
})
