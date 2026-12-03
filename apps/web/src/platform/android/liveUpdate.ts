// The live updates of the Android app (#1762): a new web bundle comes with no Play release. This is the only file
// that imports the plugin (platform.arch.test.ts), so another updater can replace it here.
//
// The bundles are at `${VITE_LIVE_UPDATE_URL}/<native level>/`: `manifest.json` and `<id>.zip`. The plugin checks
// the zip's signature with the public key of capacitor.config.ts, and refuses a zip with no signature or a bad one.
// A new bundle starts at the next cold start only: the app never reloads under a reader.
import { ErrorCode, LiveUpdate } from '@capawesome/capacitor-live-update'
import { Shell } from './shell'

/**
 * What `manifest.json` says. The publish step writes it (S3 of #1762 adds that step).
 * ponytail: the manifest itself is not signed, only the zip. So a server can give an older signed bundle again
 * (a downgrade). Sign the manifest (id + level) when that matters.
 */
interface Manifest {
  /** The bundle's tree hash, hex. */
  id: string
  nativeLevel: number
  /** SHA-256 of the zip, hex. */
  checksum: string
  /** SHA256withRSA signature of the zip, base64. */
  signature: string
}

const BASE: string | undefined = import.meta.env.VITE_LIVE_UPDATE_URL
/** The ids of the zips the plugin refused (signature, checksum, content): never downloaded again. */
const REFUSED_KEY = 'liveUpdate:refused'
const REFUSAL = /signature|checksum mismatch|index\.html/i

let started = false

/**
 * After the first real render (`platform.appStarted`): the bundle started, so the plugin cancels its rollback.
 * Then, when the app is idle, one look for a newer bundle. Once per app start. Never throws: offline, a 404 or a
 * refused zip changes nothing.
 */
export async function startLiveUpdate(): Promise<void> {
  if (started) return
  started = true
  try {
    await LiveUpdate.ready()
    await idle()
    await checkForBundle()
  } catch {
    // Silent on purpose: the next cold start tries again.
  }
}

/** Downloads the bundle of the manifest and sets it for the next start. The id it set, or null. */
export async function checkForBundle(): Promise<string | null> {
  if (!BASE || !navigator.onLine) return null
  const { level, signed } = await Shell.nativeLevel()
  if (!signed) return null
  const answer = await fetch(`${BASE}/${level}/manifest.json`, { cache: 'no-store' })
  if (!answer.ok) return null
  const m = (await answer.json()) as Partial<Manifest>
  if (m.nativeLevel !== level || typeof m.id !== 'string' || !/^[0-9a-f]{7,64}$/.test(m.id) || !m.checksum || !m.signature) return null

  const [current, next, blocked] = await Promise.all([
    LiveUpdate.getCurrentBundle(), LiveUpdate.getNextBundle(), LiveUpdate.getBlockedBundles(),
  ])
  // A bundle that rolled back is blocked, and a refused zip is remembered: neither comes again.
  if (m.id === current.bundleId || m.id === next.bundleId || blocked.bundleIds.includes(m.id) || refused().includes(m.id)) return null
  try {
    await LiveUpdate.downloadBundle({ url: `${BASE}/${level}/${m.id}.zip`, bundleId: m.id, checksum: m.checksum, signature: m.signature })
  } catch (e) {
    const { code, message } = e as { code?: string; message?: string }
    if (code !== ErrorCode.BundleAlreadyExists) {
      if (REFUSAL.test(message ?? '')) localStorage.setItem(REFUSED_KEY, JSON.stringify([...refused(), m.id].slice(-20)))
      throw e
    }
    // Set only a bundle that the plugin itself downloaded (and checked).
    if (!(await LiveUpdate.getDownloadedBundles()).bundleIds.includes(m.id)) throw e
  }
  await LiveUpdate.setNextBundle({ bundleId: m.id })
  return m.id
}

function refused(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(REFUSED_KEY) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** The id of the bundle that runs now; null for the APK's own bundle. */
export async function currentBundle(): Promise<string | null> {
  return (await LiveUpdate.getCurrentBundle()).bundleId
}

const idle = () => new Promise<void>((resolve) => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 5000 })
  else setTimeout(resolve, 2000)
})
