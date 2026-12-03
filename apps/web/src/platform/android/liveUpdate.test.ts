import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({
  ready: vi.fn(async () => ({})),
  getCurrentBundle: vi.fn(async () => ({ bundleId: null as string | null })),
  getNextBundle: vi.fn(async () => ({ bundleId: null as string | null })),
  getBlockedBundles: vi.fn(async () => ({ bundleIds: [] as string[] })),
  downloadBundle: vi.fn(async () => {}),
  getDownloadedBundles: vi.fn(async () => ({ bundleIds: [] as string[] })),
  setNextBundle: vi.fn(async () => {}),
}))
const shell = vi.hoisted(() => ({ nativeLevel: vi.fn(async () => ({ level: 1, signed: true })) }))
vi.mock('@capawesome/capacitor-live-update', () => ({ LiveUpdate: plugin, ErrorCode: { BundleAlreadyExists: 'BUNDLE_ALREADY_EXISTS' } }))
vi.mock('./shell', () => ({ Shell: shell }))
vi.stubEnv('VITE_LIVE_UPDATE_URL', 'https://example.test/android-bundles')

const { checkForBundle } = await import('./liveUpdate')

const MANIFEST = { id: 'abc1234', nativeLevel: 1, checksum: 'ff', signature: 'c2ln' }
const serve = (status: number, body: unknown = MANIFEST) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

describe('the live update check', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    serve(200)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('downloads a new bundle with its checksum and signature, and sets it for the next start', async () => {
    expect(await checkForBundle()).toBe('abc1234')
    expect(fetch).toHaveBeenCalledWith('https://example.test/android-bundles/1/manifest.json', { cache: 'no-store' })
    expect(plugin.downloadBundle).toHaveBeenCalledWith({
      url: 'https://example.test/android-bundles/1/abc1234.zip', bundleId: 'abc1234', checksum: 'ff', signature: 'c2ln',
    })
    expect(plugin.setNextBundle).toHaveBeenCalledWith({ bundleId: 'abc1234' })
  })

  it('offline: asks nothing', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await checkForBundle()).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('the bundle that runs now: downloads nothing', async () => {
    plugin.getCurrentBundle.mockResolvedValueOnce({ bundleId: 'abc1234' })
    expect(await checkForBundle()).toBeNull()
    expect(plugin.downloadBundle).not.toHaveBeenCalled()
  })

  it('a bundle that rolled back: never again', async () => {
    plugin.getBlockedBundles.mockResolvedValueOnce({ bundleIds: ['abc1234'] })
    expect(await checkForBundle()).toBeNull()
    expect(plugin.downloadBundle).not.toHaveBeenCalled()
  })

  it('no manifest (404): nothing changes', async () => {
    serve(404, {})
    expect(await checkForBundle()).toBeNull()
    expect(plugin.downloadBundle).not.toHaveBeenCalled()
  })

  it('a manifest of another native level: refused', async () => {
    serve(200, { ...MANIFEST, nativeLevel: 2 })
    expect(await checkForBundle()).toBeNull()
    expect(plugin.downloadBundle).not.toHaveBeenCalled()
  })

  it('an APK with no public key: takes no bundle', async () => {
    shell.nativeLevel.mockResolvedValueOnce({ level: 1, signed: false })
    expect(await checkForBundle()).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('a refused zip (bad signature): not set for the next start, and never downloaded again', async () => {
    plugin.downloadBundle.mockRejectedValueOnce(new Error('Signature verification failed.'))
    await expect(checkForBundle()).rejects.toThrow('Signature')
    expect(plugin.setNextBundle).not.toHaveBeenCalled()
    expect(await checkForBundle()).toBeNull()
    expect(plugin.downloadBundle).toHaveBeenCalledTimes(1)
  })

  it('a failed request is not a refusal: the next check downloads again', async () => {
    plugin.downloadBundle.mockRejectedValueOnce(Object.assign(new Error('Download failed.'), { code: 'REQUEST_FAILED' }))
    await expect(checkForBundle()).rejects.toThrow()
    expect(await checkForBundle()).toBe('abc1234')
  })

  it('a bundle the plugin already downloaded: set for the next start', async () => {
    plugin.downloadBundle.mockRejectedValueOnce(Object.assign(new Error('exists'), { code: 'BUNDLE_ALREADY_EXISTS' }))
    plugin.getDownloadedBundles.mockResolvedValueOnce({ bundleIds: ['abc1234'] })
    expect(await checkForBundle()).toBe('abc1234')
    expect(plugin.setNextBundle).toHaveBeenCalledWith({ bundleId: 'abc1234' })
  })

  it('already exists, but not in the downloaded list: never set', async () => {
    plugin.downloadBundle.mockRejectedValueOnce(Object.assign(new Error('exists'), { code: 'BUNDLE_ALREADY_EXISTS' }))
    await expect(checkForBundle()).rejects.toThrow('exists')
    expect(plugin.setNextBundle).not.toHaveBeenCalled()
  })

  it.each(['.', '..', 'public', 'ABC1234', 'abc12', '../x'])('a manifest id that is not a hex hash (%s): refused', async (id) => {
    serve(200, { ...MANIFEST, id })
    expect(await checkForBundle()).toBeNull()
    expect(plugin.downloadBundle).not.toHaveBeenCalled()
    expect(plugin.setNextBundle).not.toHaveBeenCalled()
  })
})
