/**
 * The install move (#1643): this app installs over the Expo app, and its first launch takes that app's data.
 * - The database: `ShellPlugin` copies expo-sqlite's file to the SQLite plugin's place, checks the copy, and
 *   only then gives it the plugin's name. The books' files need no move (both apps keep them in `files/v2/`).
 * - AsyncStorage: the keys this app reads under the same name and shape go to localStorage (`native.ts`).
 * - The tokens are not moved (owner 2026-11-28): the reader signs in once, and the sign-in claims the library.
 * Nothing of the Expo app is changed or deleted. A launch with nothing to move costs one short native call.
 */
import { reportError } from '../../lib/sentry'
import { Shell } from './shell'
import { readSettings } from './vocabReminder'

const REMINDER = 'vocab.reminder.settings'
/**
 * `textstack_v2_wipe_pending` is a safety key (#1608): without it, a sign-out whose wipe failed in the Expo
 * app would list that account's books here. Not carried: `textstack_native_language_confirmed` (the Expo app
 * stores who confirmed, this app stores '1'), so the reader confirms the carried language once.
 */
export const CARRIED_KEYS = ['textstack_v2_wipe_pending', 'textstack_v2_owner_email', 'v2.lastStatus', 'textstack_native_language', REMINDER]
const KEYS_DONE = 'installMove.keys'

async function carryKeys(): Promise<void> {
  const { values } = await Shell.expoStoredKeys({ keys: CARRIED_KEYS })
  for (const [key, value] of Object.entries(values)) {
    if (!CARRIED_KEYS.includes(key)) continue
    // The Expo app's scheduled notification is gone with that app: the time is kept, the reminder is off
    // until the reader turns it on here (which schedules it).
    localStorage.setItem(key, key === REMINDER ? JSON.stringify({ ...readSettings(value), enabled: false }) : value)
  }
  localStorage.setItem(KEYS_DONE, '1')
}

async function run(): Promise<void> {
  const { moved, fromExpo, counts, damaged } = await Shell.moveExpoDatabase()
  if (moved) console.info('[install move] database moved, rows:', JSON.stringify(counts))
  if (damaged) reportError(new Error(`install move: the Expo app's database is damaged: ${damaged}`), { area: 'install-move' })
  // The keys belong to the moved database only (never to a database this app made), and the move is not
  // done without them: a database with no safety key could list a signed-out account's books.
  if (fromExpo && !localStorage.getItem(KEYS_DONE)) await carryKeys()
}

let done: Promise<void> | null = null

/**
 * Once per process, a failure too: the next launch tries again (a new try copies and checks the whole
 * database). The device database waits for it (`sqliteDb.ts`): while the move fails, no database opens, so
 * no empty one takes the place of the copy and no book is listed without the safety key.
 */
export function installMove(): Promise<void> {
  return (done ??= run().catch((e: unknown) => {
    console.warn('[install move] failed:', e)
    reportError(e, { area: 'install-move' })
    throw e
  }))
}
