/**
 * What the Android library sync needs of the server (#1025): the status probe, the session guard, and the upload of a
 * book's file from the device (the shared sequence, `uploadFile`, over the device's IO). The Library and the book page
 * are not here: they read the device database (`library.ts`).
 */
import { AsyncStorage, NetInfo, deviceFileBlob, uuid } from './native'
import {
  syncApi, ApiError, isOfflineError, SYNC_OFF, sha256Of, createEpochGuard, uploadFile, FileUploadError,
  type SyncSwitch, type ClientFormat,
} from '@textstack/shared'

export { FileUploadError, sha256Of }

// ---- The probe ----------------------------------------------------------------------------------

let probe: Promise<SyncSwitch> | null = null
/**
 * The server's last status answer for this account (M5 #1031): whether the V2 sync may run now (`syncOn`, the
 * library sync) and the part size an upload takes. Every client call is V2 since M6; this only says whether the
 * server answered for this session. An offline cold start or a 503 pause keeps the last stored answer; only the
 * server's 200/404 changes it; sign-out and an account change forget it (`forgetSyncAnswer`).
 */
let known: SyncSwitch = SYNC_OFF
/** Bumped by `forgetSyncAnswer`: a probe started before it answers for the previous account, and is dropped. */
let generation = 0
const setKnown = (s: SyncSwitch) => { known = s }
/** `known` is newer than the device's copy (the server answered, or the answer was forgotten): a late read keeps out. */
let settled = false
const LAST_ANSWER_KEY = 'v2.lastStatus'
const hydrate = () => AsyncStorage.getItem(LAST_ANSWER_KEY).then((v) => {
  const s = v ? (JSON.parse(v) as SyncSwitch) : null
  if (!settled && s && typeof s.enabled === 'boolean') setKnown({ enabled: s.enabled, maxPartBytes: Number(s.maxPartBytes) || 0 })
}, () => {})
// The stored answer into `known` (a local read, never the network).
void hydrate()
const answer = (s: SyncSwitch, gen: number) => {
  if (gen !== generation) return known // the previous account's probe
  settled = true
  setKnown(s)
  AsyncStorage.setItem(LAST_ANSWER_KEY, JSON.stringify(s)).catch(() => {})
  return s
}
/** Sign-out, an auth failure, another account signing in: the answer was the previous account's. Asked again next. */
export function forgetSyncAnswer() {
  generation++
  settled = true
  setKnown(SYNC_OFF)
  probe = null
  unreached = false
  AsyncStorage.removeItem(LAST_ANSWER_KEY).catch(() => {})
}
/** The last probe never reached the server: the last answer stands until the network is back, then asked again. */
let unreached = false

/**
 * `GET /me/v2/status`, once per app start with a session: 200 on, 404 off (a server without the route); both stored. A 401 (no
 * session yet) is asked again by the next call; a network failure — the usual mobile cold start — or a 503 keeps
 * the last answer until the network is back. Started by the session (AuthContext) and by the first call that
 * needs the answer, whichever comes first.
 */
export function startSyncProbe(): Promise<SyncSwitch> {
  if (probe) return probe
  const seen = onlineEvents
  const gen = generation
  probe = syncApi.getStatus().then(
    (s) => answer({ enabled: true, maxPartBytes: s.maxPartBytes }, gen),
    (e) => {
      if (gen !== generation) return known // the previous account's probe: nothing of it stays
      if (e instanceof ApiError && e.status === 404) return answer(SYNC_OFF, gen)
      if (e instanceof ApiError && e.status === 401) probe = null
      // Never reached, or V2 paused (503 `v2_unavailable`): asked again after a reconnect.
      else if ((unreached = isOfflineError(e) || (e instanceof ApiError && e.status === 503))) {
        watchReconnect()
        // The network came back while this one was in flight: that reconnect is spent, so ask again now.
        if (onlineEvents !== seen) forgetUnreached()
      }
      return known
    },
  )
  return probe
}

/** An unreached probe is stale: the next call asks again. */
function forgetUnreached() {
  if (!unreached) return
  unreached = false
  probe = null
}

/** The NetInfo subscription, once one probe went unreached (kept for the app's life). */
let unwatch: (() => void) | null = null
/** Online events seen: a probe in flight across one is not left stale when it then fails. */
let onlineEvents = 0

/**
 * The network coming back marks an unreached probe stale here, inside the NetInfo event (#1141).
 * Screens learn of a reconnect from a React effect, which runs after this: without it their calls still
 * read the offline answer and skipped the sync. Offline nothing changes: no event, no network wait on the reading path.
 */
function watchReconnect() {
  if (unwatch) return
  unwatch = NetInfo.addEventListener((s) => {
    if (!(s.isInternetReachable ?? s.isConnected)) return
    onlineEvents++
    forgetUnreached()
  })
}

/** Whether the server answered the status probe for this session (the sync's gate): `if (await syncOn()) …`. */
export const syncOn = async () => (await startSyncProbe()).enabled

/** Bumped by `syncStore.reset()`. */
let epoch = 0
/** The session guard of the library sync: `reset()` on sign-out and on an account change. It keeps no data. */
export const syncStore = {
  reset() {
    syncApi.forgetPulls()
    epoch++
  },
}
export const { resetSince, whileCurrent } = createEpochGuard(() => epoch)

/** Tests only: forget the probe and the session. */
export function resetSyncForTests() {
  probe = null
  known = SYNC_OFF
  generation++
  settled = false
  unreached = false
  unwatch?.()
  unwatch = null
  syncStore.reset()
}

// ---- Upload -------------------------------------------------------------------------------------

/** The picked file's bytes, read a range at a time (a `Blob` read through the WebView on the device). */
export interface ByteSource {
  size: number
  read(offset: number, length: number): Uint8Array | Promise<Uint8Array>
  close(): void
}

export interface UploadIo {
  open(uri: string): ByteSource | Promise<ByteSource>
  /** One part's bytes to its route. */
  sendPart(bookId: string, fileId: string, index: number, bytes: Uint8Array): Promise<unknown>
  /** Hands the JS thread back between chunks: hashing 80 MB in one go freezes the screen. Throws `aborted` once cancelled. */
  yieldNow(): Promise<void>
}

export const MAX_DEVICE_PART_BYTES = 8 * 1024 * 1024

/**
 * An upload on V2: the shared sequence (`@textstack/shared` upload) over the device's IO — the
 * streamed hash, a part read from the file at a time. `existing`: nothing was sent (the book had
 * these bytes). ponytail: progress moves per part.
 */
export async function uploadBook(
  file: { uri: string; name: string; format?: ClientFormat },
  maxPartBytes: number,
  io: UploadIo,
  onProgress?: (percent: number) => void,
  /**
   * A synced local book (R6 file sync): its bytes go to its current file only, never a new import.
   * Its retained copy is named by its sha256, so the hash is not recomputed (the server's sha256
   * check on complete is the backstop).
   */
  target?: { bookId: string; fileId: string; sha256: string },
): Promise<{ bookId: string; existing: boolean }> {
  const source = await io.open(file.uri)
  try {
    // RN fetch sends a typed-array body as base64 over the bridge: an 80 MB part would peak near
    // 200 MB of JS memory on Hermes, so a part is at most 8 MB whatever the server takes.
    const { bookId, sent } = await uploadFile({ name: file.name, size: source.size, format: file.format }, Math.min(Math.max(1, maxPartBytes), MAX_DEVICE_PART_BYTES), {
      known: target && { bookId: target.bookId, fileId: target.fileId },
      newId: () => uuid.v4(),
      hash: () => (target ? Promise.resolve(target.sha256) : sha256Of(source, io.yieldNow)),
      sendPart: async ({ bookId, fileId, index, partCount, start, end }) => {
        await io.sendPart(bookId, fileId, index, await source.read(start, end - start))
        onProgress?.(((index + 1) / partCount) * 100)
      },
      skipped: ({ index, partCount }) => onProgress?.(((index + 1) / partCount) * 100),
      // A cancel while the last part was in flight: never complete it (the cancel point throws `aborted`).
      beforeComplete: io.yieldNow,
    })
    return { bookId, existing: !sent }
  } finally {
    source.close()
  }
}

/**
 * The device's bytes: the file read through the WebView as a `Blob` (`deviceFileBlob`), a range sliced at a time,
 * each part a `Uint8Array` body through `fetch` (PDD "File sync upload protocol").
 * `isCancelled` stops before the next part, and before the next hash chunk.
 */
export function deviceUploadIo(isCancelled: () => boolean): UploadIo {
  return {
    async open(uri) {
      // Read only: a fetch never creates a missing file (#1610: a 0-byte book).
      const blob = await deviceFileBlob(uri)
      return {
        size: blob.size,
        read: async (offset, length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
        close: () => {},
      }
    },
    async sendPart(bookId, fileId, index, bytes) {
      if (isCancelled()) throw cancelled()
      return syncApi.putPart(bookId, fileId, index, bytes)
    },
    // Also the hash loop's cancel point (#1143): Cancel stops within one chunk, not after the whole hash.
    yieldNow: async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (isCancelled()) throw cancelled()
    },
  }
}

const cancelled = () => Object.assign(new Error('Upload cancelled'), { aborted: true })
