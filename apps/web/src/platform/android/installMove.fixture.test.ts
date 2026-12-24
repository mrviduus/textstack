// @vitest-environment node
// The install move's story (#1643): the Expo app's database, as the SQLite plugin's connection opens it after the
// copy. `__fixtures__/expo-install.sql` is the dump of a debug install of the Expo app (2026-11-29): one book
// on the device, finished, with one highlight and reading sessions the server does not have yet.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createLocalLibrary } from './localLibrary'
import { toDb } from './sqliteDb'
import { memoryConnection } from './sqliteShim'

const TABLES = ['annotations', 'books', 'meta', 'outbox', 'reading_sessions', 'reading_state', 'vocabulary']

it('theExpoAppsDatabase_OpenedByThisApp_KeepsEveryRowAndTheUnsentChanges', async () => {
  const c = memoryConnection()
  c.raw.exec(readFileSync(new URL('./__fixtures__/expo-install.sql', import.meta.url), 'utf8'))
  const counts = () => Object.fromEntries(TABLES.map((t) => [t, (c.raw.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n]))
  const before = counts()
  expect(before).toEqual({ annotations: 1, books: 1, meta: 4, outbox: 4, reading_sessions: 3, reading_state: 1, vocabulary: 0 })

  const lib = createLocalLibrary(toDb(c))
  const books = await lib.books()   // the first call runs this app's schema upgrade over the Expo app's tables

  // Only the cursor of the library goes, and the marker of the schema comes: the next sync reads the books again, for the Library's list (#2084).
  expect(counts()).toEqual({ ...before, meta: 4 })
  expect(await lib.cursor('library')).toBeNull()
  expect(books).toMatchObject([{ title: 'TS Synthetic KF8', local: true, finished: true, format: 'mobi' }])
  // What the Expo app had not sent is still queued: the first sync after the sign-in sends it.
  expect((await lib.outbox()).map((o) => o.kind).sort()).toEqual(['annotation', 'session', 'session', 'session'])
  expect(await lib.owner()).toEqual({ id: '1015a3f2-f870-46b5-9006-5a602e30d308', guest: false })
})
