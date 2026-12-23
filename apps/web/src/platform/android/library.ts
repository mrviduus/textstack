// The seam's `library` on Android. Online it is the web's own calls (`api/userBooks`: the shared client, in bearer
// mode here). The device library stands in when they cannot answer, as in the Expo Library screen: offline, or
// with no session, the books whose file is on this device (#1532, #1608). Delete is device-first (#1189).
import { ApiError, capabilitiesFor, FileUploadError, isOfflineError } from '@textstack/shared'
import { uploadBook } from '../../api/sync'
import * as web from '../../api/userBooks'
import type { UserBook, UserBookDetail, UserBookProgress } from '../../api/userBooks'
import type { Platform, SyncStatus } from '../index'
import { storedUser } from './account'
import { APP_HEADERS, freshAccessToken, getAccessToken, onUnauthorized } from './api'
import { cachedUserBookDetail, deviceUserBooks } from './cachedUserBookDetail'
import { withDeadline } from './deadline'
import { keptCoverUrl } from './imageSrc'
import { deleteBook, retainBook } from './deviceDownload'
import { deviceLocalLibrary, deviceRemovals, LAST_SYNC, signedOutMayList } from './deviceLibrary'
import { syncLibrary, type SyncResult } from './librarySync'
import { startSyncProbe } from './syncClient'
import { uuid } from './native'
import { emitDataChange } from '../../lib/dataEvents'

/** The last pass refused this device's library: it is another account's. */
let refused = false
/** The last pass ended with an error: a change not sent, or the server not reached (#1872). */
let failed = false
/** The server has the sync off (the probe): no pass can do anything (#1872). */
let off = false
/** The passes that run now (#1872): the status shows "Syncing". */
let busy = 0
/** The account of the last pass: a new account never sees the old one's "Could not sync". */
let lastUser: string | null = null

/**
 * #2077: a phone often has no network for the first seconds after the app opens. A full pass that stopped
 * early runs again after each of these waits. In a long outage they are used once: then the usual triggers go on.
 */
const RETRY_MS = [2_000, 5_000, 15_000]
let retries = 0
let retry: ReturnType<typeof setTimeout> | undefined

/**
 * No try waits any more, and the next failure has all of them again: a new trigger, another account. `hidden`: it has
 * none (a pass that still runs when the app is hidden can stop later); the return of the app gives them back.
 */
export function resetRetry(hidden = false) {
  clearTimeout(retry)
  retry = undefined
  retries = hidden ? RETRY_MS.length : 0
}

/** Passes come close together at start: one that fails while a try waits changes nothing. */
function retryLater() {
  if (retry !== undefined || retries >= RETRY_MS.length) return
  retry = setTimeout(() => { retry = undefined; retries++; syncSoon() }, RETRY_MS[retries])
}

/** What the Library shows (#1861): a full pass with all done is the "Synced" time; any pass may change the rest. */
function ended(result: SyncResult, pushOnly: boolean) {
  if (result === 'dropped') return
  // A push-only pass pulls nothing: the full pass that failed is still owed.
  if (!pushOnly) {
    if (result === 'stopped') retryLater()
    else resetRetry()
  }
  refused = result === 'refused'
  failed = result === 'failed' || result === 'stopped'
  off = result === 'off'
  if (result === 'done' && !pushOnly) localStorage.setItem(LAST_SYNC, String(Date.now()))
  emitDataChange('sync')
}

/**
 * One library sync pass for the stored session ('off' with none). Opportunistic: nothing on the reading path waits
 * for it. A mounted reader joins with its host (`holdReaderHost`). `pushOnly`: the outbox only (the app goes to the
 * background). Each pass that ends sends 'sync' (#1861): the Library reads its list again. #1872: a pass sends
 * 'sync-status' when it starts and when it ends, for the status only (the Library list is not read again for it).
 */
export async function syncNow(retryFailed = false, pushOnly = false): Promise<SyncResult> {
  const user = await storedUser()
  if (!user) return 'off'
  if (user.id !== lastUser) { lastUser = user.id; failed = false; resetRetry() }
  if (retryFailed) resetRetry()
  busy++
  emitDataChange('sync-status')
  try {
    return await syncLibrary(deviceLocalLibrary(), { userId: user.id, guest: capabilitiesFor(user).isGuest, newId: uuid.v4, reader: () => null, retryFailed, pushOnly, ended })
  } finally {
    busy--
    emitDataChange('sync-status')
  }
}

/**
 * What the sync status says (#1861, #1872): when a full pass last ended with everything sent and pulled, how many
 * changes still wait in the outbox, if the library is another account's, if a pass runs now, if one will try again soon, if the last one failed, and if the server has the sync off.
 */
export async function syncStatus(): Promise<SyncStatus> {
  return { last: Number(localStorage.getItem(LAST_SYNC)) || null, pending: (await deviceLocalLibrary().outbox()).length, refused, running: busy > 0, retrying: retry !== undefined, failed, off }
}

/** A pass that only warns: the triggers (a session, the network back, the app shown or hidden) wait for nothing. */
export const syncSoon = (retryFailed = false, pushOnly = false) => void syncNow(retryFailed, pushOnly).catch((e: unknown) => console.warn('[v2] sync failed:', e))

/**
 * One upload part (web `sendPart`'s contract) with the bearer: the web XHR sends cookies, which this app has not.
 * A 401 refreshes and tries once more; a 413 is the quota or a file too large, as on the web. As the web's
 * `withOneRetry`: a dropped connection or a 5xx (nginx's limit answers 503) sends the part once more, a 429 after
 * the limiter's window.
 */
async function sendPart(url: string, part: Blob, onLoaded: (loaded: number) => void): Promise<void> {
  const put = async (token: string | null) => fetch(url, {
    method: 'PUT',
    headers: { ...APP_HEADERS, 'Content-Type': 'application/octet-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: part,
  })
  const attempt = async () => {
    const first = await put(await freshAccessToken())
    return first.status === 401 ? put(await onUnauthorized()) : first
  }
  // Only a dropped connection (fetch's TypeError) is sent again; any other error is the reader's to see.
  let res = await attempt().catch((e: unknown) => { if (e instanceof TypeError) return null; throw e })
  if (!res || res.status >= 500 || res.status === 429) {
    if (res?.status === 429) await new Promise((r) => setTimeout(r, web.RATE_LIMIT_WAIT_MS))
    res = await attempt()
  }
  if (!res.ok) {
    // V2 answers `{code, message}`; a 413 with `current` is the quota, one without it (nginx's body cap) is a file too large.
    const body = await res.json().catch(() => null) as { message?: string; current?: { used: number; limit: number } } | null
    if (res.status === 413 && body?.current) throw new FileUploadError('quota_exceeded', body.current)
    const err = new ApiError(res.status, body?.message || (res.status === 413 ? 'File is too large to upload. Try a smaller file.' : `Upload failed: ${res.status}`))
    err.body = body // `syncErrorOf` reads the code, as for any V2 call
    throw err
  }
  onLoaded(part.size)
}

/** How long the upload dialog waits for the new book's file to be on this device. */
const KEEP_UPLOAD_MS = 15_000

const hasSession = async () => !!(await getAccessToken().catch(() => null))

/** The Library rows of the books on this device (the Expo `cachedUserBook`, with the web row's extra fields). */
async function deviceShelf(): Promise<UserBook[]> {
  const [books, removed] = await Promise.all([deviceUserBooks(deviceLocalLibrary()), deviceRemovals()])
  // The cover the device keeps (#1857): the local library keeps no cover of its own.
  return Promise.all(books.filter((b) => !removed.has(b.id))
    .map(async (b): Promise<UserBook> => ({ ...b, coverPath: await keptCoverUrl(b.id), title: b.title ?? '', status: 'Ready', slug: '', description: null })))
}

/**
 * `work`, or the device's answer: with no session, or when the server cannot give one. `anyError`: every failure but
 * a 404 (a book's page, as the Expo book screen); else offline only (the list: a server error is the caller's).
 */
async function orDevice<T>(work: () => Promise<T>, device: () => Promise<T>, anyError = false): Promise<T> {
  if (!(await hasSession())) return device()
  try {
    return await work()
  } catch (e) {
    if (isOfflineError(e) || (anyError && (e as { status?: number } | null)?.status !== 404)) return device()
    throw e
  }
}

/** #1608: with no session the device's rows are listed only while no sign-out wipe is owed (they are another's then). */
const deviceMayAnswer = async () => (await hasSession()) || (await signedOutMayList())

/**
 * #2038: `work`'s answer with the finishes the server has not taken yet. They are read first: a finish sent meanwhile
 * is in one of the two answers.
 */
async function withOwedFinishes<T>(work: () => Promise<T>, apply: (answer: T, owed: Map<string, string>) => T): Promise<T> {
  const owed = await deviceLocalLibrary().owedFinishes().catch(() => new Map<string, string>())
  return apply(await work(), owed)
}

const asFinished = <B extends { id: string; completedAt: string | null }>(b: B, owed: Map<string, string>): B =>
  b.completedAt || !owed.has(b.id) ? b : { ...b, completedAt: owed.get(b.id)! }

/** How long "Mark as unfinished" waits for a finish that is still on its way to the server. */
const OWED_FINISH_MS = 10_000

/**
 * #2038: before "Mark as unfinished": a finish of these books still owed is sent first. Passes run one at a time, so a
 * write already on its way lands before the server is asked to clear it, never after.
 */
async function sendOwedFinishes(ids: string[]): Promise<void> {
  const owed = await deviceLocalLibrary().owedFinishes()
  if (!ids.some((id) => owed.has(id))) return
  await withDeadline(syncNow(false, true), OWED_FINISH_MS).catch((e: unknown) => console.warn('[v2] owed finish not sent yet:', e))
}

export const library: Platform['library'] = {
  withoutSession: true,
  async getUserBooks() {
    return orDevice(
      async () => {
        // #1189: a book deleted here whose removal the server has not taken yet stays hidden.
        const [books, removed] = await Promise.all([
          withOwedFinishes(web.getUserBooks, (list, owed) => list.map((b) => asFinished(b, owed))),
          deviceRemovals().catch(() => new Set<string>()),
        ])
        return books.filter((b) => !removed.has(b.id))
      },
      async () => ((await deviceMayAnswer()) ? deviceShelf() : []),
    )
  },
  async getUserBook(id) {
    return orDevice(() => withOwedFinishes(() => web.getUserBook(id), asFinished), async () => {
      const b = (await deviceMayAnswer()) ? (await deviceLocalLibrary().books()).find((x) => x.id === id && x.local) : undefined
      if (!b) throw Object.assign(new Error('Book not found'), { status: 404 })
      return { ...cachedUserBookDetail(b), coverPath: await keptCoverUrl(b.id), toc: null, status: 'Ready' } as UserBookDetail
    }, true)
  },
  async getUserBookProgress(id) {
    return orDevice(() => web.getUserBookProgress(id), async (): Promise<UserBookProgress | null> => {
      if (!(await deviceMayAnswer())) return null
      const place = (await deviceLocalLibrary().progress()).get(id)
      return place ? { chapterSlug: null, locator: null, percent: place.fraction, updatedAt: place.at ? new Date(place.at).toISOString() : null, positionJson: null, clientUpdatedAt: null } : null
    }, true)
  },
  getUserTags: () => orDevice(() => web.getUserTags(), async () => []),
  // The web upload sequence with a bearer part sender. Then the book is kept on this device, as a Download does:
  // the reader opens the retained file, and the upload dialog goes straight to the reader.
  // ponytail: the bytes come back from the server; keep the picked file itself if a big book makes that slow.
  async uploadUserBook(file, onProgress) {
    const server = await startSyncProbe()
    if (!server.enabled) throw new ApiError(503, 'Upload failed: the server is unavailable, try again later')
    const result = await uploadBook(file, server.maxPartBytes, sendPart, onProgress)
    // A failure here is not the upload's, and a slow one does not hold the dialog: the reader's open tries again.
    await withDeadline(retainBook(result.userBookId, () => syncNow()), KEEP_UPLOAD_MS)
      .catch((e: unknown) => console.warn('[v2] upload not kept on the device yet:', e))
    return result
  },
  // Off this device too (rows, queued writes, the retained file), offline and with no account; the pass pushes the removal.
  deleteUserBook: (id) => deleteBook(id, async () => {}, () => syncSoon()),
  markUserBookComplete: (id) => web.markUserBookComplete(id),
  // #2038: off this device too, or a finish still in the outbox would come back.
  async unmarkUserBookComplete(id) {
    await sendOwedFinishes([id])
    const outcome = await web.unmarkUserBookComplete(id)
    if (outcome === 'done') await deviceLocalLibrary().unfinish(id)
    return outcome
  },
  // #1917: the server's book only (the description is not kept on the device): online, as the book page shows it.
  setUserBookDescription: (id, text) => web.setUserBookDescription(id, text),
  async bulkFinishUserBooks(ids, isFinished) {
    if (!isFinished) await sendOwedFinishes(ids)
    const result = await web.bulkFinishUserBooks(ids, isFinished)
    if (!isFinished) for (const id of result.succeeded) await deviceLocalLibrary().unfinish(id)
    return result
  },
  // Device-first as one delete is; one pass pushes every removal. Finish and unfinish stay the server's (as in Expo).
  async bulkDeleteUserBooks(ids) {
    const result: web.BulkResult = { succeeded: [], failed: [] }
    for (const id of ids) {
      await deleteBook(id, async () => {}, () => {}).then(
        () => { result.succeeded.push(id) },
        (e: unknown) => { result.failed.push({ id, reason: (e as Error | null)?.message ?? 'failed' }) },
      )
    }
    syncSoon()
    return result
  },
  // Runs in render: never throws. The server's cover URL; `platform.imageSrc` turns it into an <img> src.
  getUserBookCoverUrl: (coverPath) => web.getUserBookCoverUrl(coverPath),
  getUserBookFileUrl: (id) => web.getUserBookFileUrl(id),
}
