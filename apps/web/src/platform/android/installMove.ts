/**
 * The install move (#1643): this app installs over the Expo app, and its first launch takes that app's data.
 * - The database: `ShellPlugin` copies expo-sqlite's file to the SQLite plugin's place, checks the copy, and
 *   only then gives it the plugin's name. The books' files need no move (both apps keep them in `files/v2/`).
 * - AsyncStorage: the keys this app reads under the same name and shape go to localStorage (`native.ts`).
 * - The tokens are not moved (owner 2026-11-28): the reader signs in once, and the sign-in claims the library.
 * Nothing of the Expo app is changed or deleted. A launch with nothing to move costs two short native calls.
 */
import { reportError } from '../../lib/sentry'
import { Shell } from './shell'
import { readSettings } from './vocabReminder'

const REMINDER = 'vocab.reminder.settings'
/**
 * `textstack_v2_wipe_pending` is a safety key (#1608): without it, a sign-out whose wipe failed in the Expo
 * app would list that account's books here.
 */
export const CARRIED_KEYS = [
  'textstack_v2_wipe_pending', 'textstack_v2_owner_email', 'v2.lastStatus',
  'textstack_native_language', 'textstack_native_language_confirmed', REMINDER,
]
const KEYS_DONE = 'installMove.keys'

async function carryKeys(): Promise<void> {
  if (localStorage.getItem(KEYS_DONE)) return
  const { values } = await Shell.expoStoredKeys({ keys: CARRIED_KEYS })
  for (const [key, value] of Object.entries(values)) {
    if (!CARRIED_KEYS.includes(key) || localStorage.getItem(key) !== null) continue
    // The Expo app's scheduled notification is gone with that app: the time is kept, the reminder is off
    // until the reader turns it on here (which schedules it).
    localStorage.setItem(key, key === REMINDER ? JSON.stringify({ ...readSettings(value), enabled: false }) : value)
  }
  localStorage.setItem(KEYS_DONE, '1')
}

let reported = false
const report = (e: unknown, step: string) => {
  console.warn(`[install move] ${step} failed:`, e)
  if (reported) return
  reported = true
  reportError(e, { area: 'install-move', step })
}

async function run(): Promise<void> {
  // The keys first: the safety key must be here before the database can list a book. A failure does not stop
  // the database (that would lock the reader out of the books for a key that is almost never set); the next
  // launch reads the keys again.
  await carryKeys().catch((e: unknown) => report(e, 'keys'))
  const { moved, counts } = await Shell.moveExpoDatabase()
  if (moved) console.info('[install move] database moved, rows:', JSON.stringify(counts))
}

let done: Promise<void> | null = null

/**
 * Once per process; a failed move is tried again by the next call. The device database waits for it
 * (`sqliteDb.ts`): while the move fails, no database opens, so no empty one can take the place of the copy.
 */
export function installMove(): Promise<void> {
  return (done ??= run().catch((e: unknown) => {
    done = null
    report(e, 'database')
    throw e
  }))
}
