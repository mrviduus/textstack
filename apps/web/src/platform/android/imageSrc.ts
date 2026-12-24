import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { syncApi } from '@textstack/shared'
import { APP_HEADERS, freshAccessToken } from './api'
import { FILES_ROOT, IMAGE_VERSIONS as VERSIONS } from './deviceLibrary'

/**
 * An API image for an `<img>`, kept on the device (#1857). A cover URL carries its version
 * (`…/cover?v=…`): the device keeps one file per image (the URL without `?v=`) and the URL it came from.
 * - A version is on the device: it shows at once, with no network. If the URL has a newer version, it comes in the
 *   background and replaces the file: the next start of the app shows it.
 * - No version on the device: it comes with the bearer, and the device keeps it.
 * - The server has no such image any more (404): the kept file goes.
 * One answer per URL, at most MAX_FETCHES at a time (a library renders every cover at once). A URL with no answer
 * is forgotten, so the next ask tries again. The files are under `<data>/v2/`: a sign-out wipes them with the
 * books (`clearDeviceFiles`). `clearImages` drops them when the account changes.
 * ponytail: no size limit; a cover of a deleted book stays until a sign-out. Add a sweep if the space matters.
 */
const MAX_FETCHES = 6
const DIR = `${FILES_ROOT}/covers`
const loaded = new Map<string, Promise<string | undefined>>()
let running = 0
const waiting: (() => void)[] = []
/** One per account: a fetch that started for the previous account keeps nothing (`clearImages`). */
let generation = 0
/** The wipe of the previous account's files: a write waits for it. */
let wiped: Promise<void> = Promise.resolve()

export function imageSrc(url: string): Promise<string | undefined> {
  let src = loaded.get(url)
  if (!src) {
    src = queued(() => load(url)).catch(() => undefined)
    loaded.set(url, src)
    void src.then((s) => { if (!s && loaded.get(url) === src) loaded.delete(url) })
  }
  return src
}

/** The account changed: the previous account's images leave memory and the device. */
export function clearImages(): void {
  for (const src of loaded.values()) void src.then((s) => { if (s?.startsWith('blob:')) URL.revokeObjectURL(s) })
  loaded.clear()
  generation++
  localStorage.removeItem(VERSIONS)
  wiped = Filesystem.rmdir({ path: DIR, directory: Directory.Data, recursive: true }).catch(() => {})
}

async function queued<T>(run: () => Promise<T>): Promise<T> {
  if (running >= MAX_FETCHES) await new Promise<void>((go) => waiting.push(go))
  running++
  try { return await run() } finally { running--; waiting.shift()?.() }
}

async function load(url: string): Promise<string | undefined> {
  const name = fileName(url)
  const version = readVersions()[name]
  // #1990: keptCoverUrl's URL with no version gives the kept file only. It is never fetched: it is one URL for every
  // version, and it is for a library with no network.
  const bare = url.endsWith('?v=')
  // The list of versions can be lost (#1990) when the file is still here: a file with no version shows too, and the
  // fetch brings its version. It can be the previous account's only until the wipe ends.
  if (!version) await wiped
  const kept = await keptSrc(name)
  if (kept) {
    if (version !== url && !bare) void queued(() => fetchAndKeep(name, url)).catch(() => {})
    return kept
  }
  if (bare) return undefined
  const fresh = await fetchAndKeep(name, url)
  return fresh && URL.createObjectURL(fresh)
}

async function fetchAndKeep(name: string, url: string): Promise<Blob | undefined> {
  const account = generation
  const fresh = await fetchImage(url).catch(() => undefined)
  if (account !== generation) return undefined
  if (fresh === 'gone') {
    await forget(name)
    return undefined
  }
  if (fresh) await keep(name, url, fresh).catch((e: unknown) => console.warn('[images] not kept on the device:', e))
  return fresh
}

/**
 * The answer must start in this time, or the fetch stops: offline, the token refresh and the request can wait for
 * a long time, and the queue must go on. The body has no limit: a big cover on a slow network still comes.
 */
const ANSWER_MS = 15_000

async function fetchImage(url: string): Promise<Blob | 'gone' | undefined> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), ANSWER_MS)
  let res: Response
  try {
    const token = await Promise.race([freshAccessToken(), new Promise<never>((_, fail) => stop.signal.addEventListener('abort', () => fail(new Error('no answer'))))])
    res = await fetch(url, { headers: { ...APP_HEADERS, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: stop.signal })
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 404) return 'gone'
  // Only an image: a captive portal answers 200 with a page.
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) return undefined
  return res.blob()
}

/** The URL of the last cover of a book the device keeps, or null: an offline Library row shows it (#1857). */
export async function keptCoverUrl(bookId: string): Promise<string | null> {
  const listed = Object.values(readVersions()).find((url) => url.split('?')[0].endsWith(`/books/${bookId}/cover`))
  if (listed) return listed
  // #1990: the WebView writes localStorage to disk some seconds after a change. When the app stops sooner, the
  // version is lost, but the file stays. A URL with no version finds that file.
  const bare = syncApi.coverUrl(bookId, '')
  await wiped
  return (await keptSrc(fileName(bare))) ? bare : null
}

/** The file of an image: its URL without the version, as a safe name. */
const fileName = (url: string) => url.split('?')[0].replace(/^https?:\/\//, '').replace(/[^\w.-]/g, '_')
const file = (name: string) => ({ path: `${DIR}/${name}`, directory: Directory.Data })

function readVersions(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(VERSIONS) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** The kept file as an `<img>` src, through the WebView (no copy of the bytes); undefined when it is not there. */
async function keptSrc(name: string): Promise<string | undefined> {
  try {
    await Filesystem.stat(file(name))
    return Capacitor.convertFileSrc((await Filesystem.getUri(file(name))).uri)
  } catch {
    return undefined
  }
}

async function keep(name: string, url: string, image: Blob) {
  const account = generation
  const data = await base64(image)
  await wiped
  if (account !== generation) return
  await Filesystem.writeFile({ ...file(name), data, recursive: true })
  localStorage.setItem(VERSIONS, JSON.stringify({ ...readVersions(), [name]: url }))
}

async function forget(name: string) {
  const versions = readVersions()
  delete versions[name]
  localStorage.setItem(VERSIONS, JSON.stringify(versions))
  await Filesystem.deleteFile(file(name)).catch(() => {})
}

const base64 = (blob: Blob) => new Promise<string>((done, fail) => {
  const reader = new FileReader()
  reader.onload = () => done(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => fail(reader.error)
  reader.readAsDataURL(blob)
})
