// @vitest-environment node
/**
 * The Android reader's saving (`createDeviceReaderSync`): the web ReaderSync contract over a real device library
 * (node:sqlite) and its host storage. Only the server of the sync pass is faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initApi, type Annotation, type PagePosition } from '@textstack/shared'
import { createLocalLibrary, type LocalLibrary } from './localLibrary'
import { memoryDb } from './sqliteShim'
import { draftConflicts } from '../../lib/noteDrafts'
import { createHostStorage, type HostFiles } from './hostStorage'
import { syncLibrary } from './librarySync'
import { resetSyncForTests, syncStore } from './syncClient'
import { NO_PLACE_YET, type SaveStatus } from '../../lib/readerSync'
import { fakeApi as fakeV2, feed, type Answer } from '../../../../../packages/shared/src/api/__tests__/fakeSyncApi'

vi.mock('./deviceDownload', () => ({ readerStorage: () => { throw new Error('the test passes its storage') } }))
vi.mock('./library', () => ({ syncSoon: () => {} }))

const { createDeviceReaderSync, recoverDrafts } = await import('./readerSync')

const V2 = 'http://api/me/v2'
const SHA = 'ab'.repeat(32)
const CFI = 'epubcfi(/6/14!/4/2/1:0)'
const NOW = Date.now()
const pos = { cfi: CFI, quote: 'It was a bright cold day', index: 6, fraction: 0.41, at: NOW - 60_000 }
const hl = { id: '11111111-1111-4111-8111-111111111111', cfi: 'epubcfi(/6/14!/4/2,/1:0,/1:5)', quote: 'It was', color: 'yellow', at: NOW - 50_000 }
const entry = (position: unknown, highlights: unknown[] = []) =>
  JSON.stringify({ v: 1, book: { sha256: SHA, size: 10, name: 'b.epub' }, position, highlights })

/** Every session a test opens, closed after it: an open one stays the mounted reader of later passes. */
const sessions: { close(): Promise<void> }[] = []
const track = <T extends { close(): Promise<void> }>(s: T) => { sessions.push(s); return s }

let n = 0
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`

/** No R2 JSON library on this device: the files are never read past the import check. */
const noFiles: HostFiles = { read: async () => null, move: async () => {}, exists: () => false, remove: () => {}, copyIn: async () => {} }

async function opened() {
  const db = memoryDb()
  const lib = createLocalLibrary(db)
  await lib.addOpened({ sha256: SHA, size: 10, title: 'T', author: '', originalName: 'b.epub', format: 'epub' }, newId)
  const bookId = (await lib.localBookId(SHA))!
  const fileId = (await lib.book(bookId))!.file_id!
  const storage = createHostStorage(noFiles, newId, lib)
  const target = { bookId, fileId, format: 'epub', sha256: SHA, size: 10, name: 'b.epub' }
  const sync = vi.fn()
  const seen = { statuses: [] as SaveStatus[], highlights: [] as unknown[][], offers: [] as PagePosition[], completed: [] as (string | null)[] }
  const open = (extra: object = {}) => track(createDeviceReaderSync(target, {
    onStatus: (s) => seen.statuses.push(s),
    onHighlights: (l) => seen.highlights.push(l),
    onNewerPlace: (p) => seen.offers.push(p),
    onCompleted: (c) => seen.completed.push(c),
    ...extra,
  }, { storage, sync }))
  return { db, lib, storage, bookId, fileId, open, seen, sync }
}

/** The highlight as the server would answer it. */
const serverForm = async (lib: LocalLibrary, bookId: string, fileId: string) => {
  const h = JSON.parse((await lib.annotation(hl.id))!.highlight)
  return {
    id: hl.id, bookId, fileId, selectedText: h.selectedText ?? h.quote, noteText: null as string | null, color: h.color,
    locator: { version: 1, scheme: 'epub-cfi', value: h.cfi, quote: h.quote }, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null as string | null, revision: 1,
  } as Annotation
}

const latest = <T,>(l: T[]): T | undefined => l[l.length - 1]
const positionOf = (json: string | null) => (JSON.parse(json!) as { position: PagePosition | null }).position

describe('the Android reader saves on the device', () => {
  let store: Map<string, string>
  beforeEach(() => {
    store = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) },
    })
    resetSyncForTests()
    n = 0
  })
  afterEach(async () => {
    await Promise.all(sessions.splice(0).map((x) => x.close()))
    vi.unstubAllGlobals()
  })

  it('restore_AfterAStoreAndAReopen_ThePlaceSurvives', async () => {
    const { open, sync } = await opened()
    const first = open()
    expect(positionOf(await first.restore())).toBeNull()
    first.store(entry(pos))
    await first.close()
    expect(sync).toHaveBeenCalled()
    const again = open()
    const json = await again.restore()
    expect(positionOf(json)).toMatchObject({ cfi: CFI, fraction: 0.41 })
    // The place only: the highlights come by `loadHighlights`.
    expect(JSON.parse(json!).highlights).toEqual([])
  })

  it('store_BeforeRestore_NotTaken', async () => {
    const { open, lib } = await opened()
    const s = open()
    s.store(entry(pos))
    await s.close()
    expect(positionOf(await lib.readEntry(SHA))).toBeNull()
  })

  it('loadHighlights_StoredHighlightAndItsNote_RoundTrip', async () => {
    const { open, seen } = await opened()
    const first = open()
    await first.restore()
    await first.loadHighlights()
    expect(seen.highlights).toEqual([[]])
    first.store(entry(pos, [hl]))
    await first.flush()
    first.setNote(hl.id, 'a note')
    // Held at once, for the host's synchronous editor.
    expect(first.note(hl.id)).toBe('a note')
    await first.close()
    expect(seen.statuses).toContain('saved')

    const again = open()
    await again.restore()
    await again.loadHighlights()
    expect(seen.highlights[1]).toEqual([expect.objectContaining({ id: hl.id, cfi: hl.cfi })])
    expect(again.note(hl.id)).toBe('a note')
    expect(again.deleted(hl.id)).toBe(false)
    await again.close()
  })

  describe('drafts of notes (#2126)', () => {
    const KEY = 'reader.noteDrafts'
    const drafts = () => JSON.parse(store.get(KEY) ?? '[]') as Record<string, unknown>[]
    /** A highlight of an account's library, made in one visit. */
    async function highlighted(account = 'reader') {
      const o = await opened()
      await o.lib.setAccount(account)
      const conflicts: { draft: { id: string; note: string | null }; theirs: string | null; gone: boolean }[][] = []
      const visit = async () => {
        const s = o.open({ onNoteConflicts: (l: never) => conflicts.push(l) })
        await s.restore()
        await s.loadHighlights()
        return s
      }
      const s = await visit()
      s.store(entry(pos, [hl]))
      await s.flush()
      return { ...o, s, visit, conflicts }
    }

    it('draft_TypedThenTheAppStopped_TheNoteIsBackOnTheNextOpen', async () => {
      const { s, visit, lib } = await highlighted()
      s.draft(hl.id, 'typed, never saved', null)
      expect(await lib.notes(SHA)).toMatchObject({ known: new Map([[hl.id, null]]) })
      await s.close()
      expect((await visit()).note(hl.id)).toBe('typed, never saved')
    })

    it('setNote_OnTheDeviceOnly_TheDraftStaysUntilTheServerHasTheNote', async () => {
      const { s } = await highlighted()
      s.setNote(hl.id, 'offline', null)
      await s.flush()
      expect(drafts()).toEqual([expect.objectContaining({ account: 'reader', book: SHA, id: hl.id, note: 'offline' })])
    })

    it('draft_TheLibraryIsAnotherAccounts_NotRead', async () => {
      const { s, visit, lib, conflicts } = await highlighted()
      s.draft(hl.id, 'private', null)
      await s.close()
      await lib.setAccount('someone-else')
      const other = await visit()
      expect(other.note(hl.id)).toBeNull()
      expect(conflicts.flat()).toEqual([])
      expect(drafts()).toEqual([expect.objectContaining({ account: 'reader', note: 'private' })])
    })

    it('draft_AnotherDeviceChangedTheNoteMeanwhile_NothingWritten_TheReaderDecides', async () => {
      const { s, visit, lib, bookId, fileId, conflicts } = await highlighted()
      s.draft(hl.id, 'mine', null)
      await s.close()
      const theirs = { ...(await serverForm(lib, bookId, fileId)), noteText: 'theirs', revision: 2 }
      await lib.setAnnotation(theirs)
      const again = await visit()
      expect(again.note(hl.id)).toBe('theirs')
      expect(latest(conflicts)).toEqual([{ draft: expect.objectContaining({ id: hl.id, note: 'mine' }), theirs: 'theirs', gone: false }])

      again.resolveNote(latest(conflicts)![0].draft as never, true)
      await again.flush()
      expect((await lib.notes(SHA)).known.get(hl.id)).toBe('mine')
      expect(latest(conflicts)).toEqual([])
    })

    it('draft_TheHighlightWasDeletedElsewhere_TheTextWaitsUntilTheReaderDiscardsIt', async () => {
      const { s, visit, lib, bookId, fileId, conflicts } = await highlighted()
      s.draft(hl.id, 'mine', null)
      await s.close()
      await lib.setAnnotation({ ...(await serverForm(lib, bookId, fileId)), deletedAt: '2026-12-01T00:00:00.000Z', revision: 2 })
      const again = await visit()
      expect(latest(conflicts)).toEqual([{ draft: expect.objectContaining({ note: 'mine' }), theirs: null, gone: true }])
      again.resolveNote(latest(conflicts)![0].draft as never, false)
      expect(drafts()).toEqual([])
    })

    it('aPassMeetsAnotherDevicesNote_WhileOursWaitsForTheDevice_TheirsIsNotWrittenOver', async () => {
      const { s, lib, bookId, fileId, storage, conflicts } = await highlighted()
      const setNote = vi.spyOn(storage, 'setNote').mockResolvedValueOnce(false)
      s.setNote(hl.id, 'mine', null)
      await vi.waitFor(() => expect(setNote).toHaveBeenCalledOnce())
      // The pass: theirs into the row, ours waits for the reader.
      draftConflicts('reader', SHA, hl.id, 'mine')
      await lib.setAnnotation({ ...(await serverForm(lib, bookId, fileId)), noteText: 'theirs', revision: 2 })
      await s.flush()
      expect((await lib.notes(SHA)).known.get(hl.id)).toBe('theirs')
      await vi.waitFor(() => expect(latest(conflicts)).toMatchObject([{ draft: { note: 'mine' }, theirs: 'theirs', gone: false }]))
    })

    it('aConflict_ItsHighlightIsNotHereYet_NotSaidToBeDeleted', async () => {
      const { s, visit, conflicts } = await highlighted()
      await s.close()
      draftConflicts('reader', SHA, '33333333-3333-4333-8333-333333333333', 'mine')
      await visit()
      expect(conflicts.flat()).toEqual([])
    })

    it('oldKeptNote_WithNoRowYet_StaysForTheNextTime', async () => {
      store.set('v2reader.unsavedNotes', JSON.stringify({ lands: { note: 'a', at: 0 }, noRow: { note: 'b', at: 0 } }))
      await recoverDrafts({ owner: async () => null, setNote: async (id: string) => id === 'lands' } as never, vi.fn())
      expect(JSON.parse(store.get('v2reader.unsavedNotes')!)).toEqual({ noRow: { note: 'b', at: 0 } })
    })

    it('remove_TheReaderDeletesTheHighlight_ItsDraftGoesToo', async () => {
      const { s } = await highlighted()
      s.draft(hl.id, 'mine', null)
      s.remove(hl.id)
      expect(drafts()).toEqual([])
    })

    it('recoverDrafts_ADeviceErrorOrNoRowYet_TheDraftWaits', async () => {
      const d = (id: string) => ({ account: 'reader', book: SHA, id, note: id, base: null, at: 0 })
      store.set(KEY, JSON.stringify([d('lands'), d('throws'), d('noRow')]))
      const storage = {
        owner: async () => ({ id: 'reader', guest: false }),
        setNote: vi.fn(async (id: string) => { if (id === 'throws') throw new Error('database locked'); return id === 'lands' }),
      }
      const sync = vi.fn()
      await recoverDrafts(storage as never, sync)
      expect(drafts().map((x) => [x.id, x.sent])).toEqual([['lands', ['lands']], ['throws', undefined], ['noRow', undefined]])
      expect(sync).toHaveBeenCalledOnce()
    })
  })

  it('remove_AStoredHighlight_DeletedHereAndNotRestored', async () => {
    const { open, seen } = await opened()
    const s = open()
    await s.restore()
    await s.loadHighlights()
    s.store(entry(pos, [hl]))
    await s.flush()
    s.remove(hl.id)
    expect(s.deleted(hl.id)).toBe(true)
    // A note on a removed highlight is ignored.
    s.setNote(hl.id, 'late')
    await s.close()

    const again = open()
    await again.restore()
    await again.loadHighlights()
    expect(seen.highlights[1]).toEqual([])
    expect(again.deleted(hl.id)).toBe(true)
    expect(again.note(hl.id)).toBeNull()
    await again.close()
  })

  it('complete_NoPlaceYet_RejectsWithNoPlaceYet_NothingFinished', async () => {
    const { open, lib } = await opened()
    const s = open()
    await s.restore()
    await expect(s.complete()).rejects.toThrow(NO_PLACE_YET)
    expect((await lib.books()).map((b) => b.finished)).toEqual([false])
    await s.close()
  })

  it('complete_WithAPlace_FinishedOnce_TheSameCompletedAtAgain', async () => {
    const { open, lib, seen } = await opened()
    const s = open()
    await s.restore()
    expect(seen.completed).toEqual([null])
    // The place just stored is written first.
    s.store(entry(pos))
    const at = await s.complete()
    expect(at).toEqual(expect.any(String))
    expect(seen.completed).toEqual([null, at])
    expect(await s.complete()).toBe(at)
    expect((await lib.books()).map((b) => b.completedAt)).toEqual([at])
    await s.close()
    // A reopen tells the host the book is finished.
    const again = open()
    await again.restore()
    expect(seen.completed[seen.completed.length - 1]).toBe(at)
    await again.close()
  })

  it('everyMember_Offline_NoNetworkCall', async () => {
    const fetch = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    vi.stubGlobal('fetch', fetch)
    const { open, seen } = await opened()
    const s = open()
    await s.restore()
    await s.loadHighlights()
    s.store(entry(pos, [hl]))
    await s.flush()
    s.setNote(hl.id, 'offline')
    s.flushKeepalive(entry({ ...pos, fraction: 0.5 }, [hl]))
    await s.complete()
    s.remove(hl.id)
    await s.close(entry({ ...pos, fraction: 0.6 }, [hl]))
    expect(fetch).not.toHaveBeenCalled()
    expect(seen.statuses).not.toContain('unsaved')
    const again = open()
    expect(positionOf(await again.restore())).toMatchObject({ fraction: 0.6 })
    await again.close()
  })

  it('store_TheWriteFails_UnsavedThenWrittenByTheFlush', async () => {
    const { open, storage, lib, seen } = await opened()
    const write = storage.writeStore
    storage.writeStore = vi.fn(write).mockRejectedValueOnce(new Error('SQLITE_FULL'))
    const s = open()
    await s.restore()
    s.store(entry(pos))
    await s.flush()
    expect(seen.statuses[seen.statuses.length - 1]).toBe('unsaved')
    // The same payload again is no change: the flush writes what did not land.
    await s.flush()
    expect(seen.statuses[seen.statuses.length - 1]).not.toBe('unsaved')
    expect(positionOf(await lib.readEntry(SHA))).toMatchObject({ cfi: CFI })
    await s.close()
  })

  it('store_AGuestMintOrSignInWhileReading_StillSaved', async () => {
    const { open, lib, seen } = await opened()
    const s = open()
    await s.restore()
    // A new session resets the V2 caches and their epoch (account.ts `begin`): the reading path needs no account.
    syncStore.reset()
    s.store(entry(pos))
    await s.flush()
    expect(positionOf(await lib.readEntry(SHA))).toMatchObject({ cfi: CFI })
    expect(seen.statuses).not.toContain('unsaved')
    await s.close()
  })

  it('store_TheLibraryWipedWhileReading_UnsavedNotSilent', async () => {
    const { open, lib, seen } = await opened()
    const s = open()
    await s.restore()
    // Sign-out (#1070): the rows go; nothing may be written for another account, and the reader is told.
    await lib.wipe()
    s.store(entry(pos))
    await s.flush()
    expect(seen.statuses[seen.statuses.length - 1]).toBe('unsaved')
    expect(await lib.readEntry(SHA)).toBeNull()
    await s.close()
  })

  it('setNote_ANoteNeverReadOnTheDevice_RefusedAndUnsaved_TheRealNoteKept', async () => {
    const { db, open, lib, seen } = await opened()
    await lib.writeEntry(SHA, entry(pos, [hl]), newId)
    // A row from before notes were kept: its server note not read yet (Expo shows the editor loading).
    db.raw.prepare('UPDATE annotations SET note = ?, note_known = 0 WHERE id = ?').run('the real note', hl.id)
    const s = open()
    await s.restore()
    await s.loadHighlights()
    s.setNote(hl.id, 'typed over')
    await s.flush()
    expect(seen.statuses[seen.statuses.length - 1]).toBe('unsaved')
    await s.close()
    expect(db.raw.prepare('SELECT note FROM annotations WHERE id = ?').get(hl.id)).toEqual({ note: 'the real note' })
  })

  it('close_TheEditorsNoteBeforeTheLastStoreThatMakesItsHighlight_BothSaved', async () => {
    const { open, seen } = await opened()
    const s = open()
    await s.restore()
    await s.loadHighlights()
    // Pagehide's order in ReaderHost: `flushDraft` (the note) first, then the page's last store with `close(last)`.
    s.setNote(hl.id, 'from the editor')
    expect(s.note(hl.id)).toBe('from the editor')
    await s.close(entry(pos, [hl]))
    const again = open()
    await again.restore()
    await again.loadHighlights()
    expect(seen.highlights[1]).toEqual([expect.objectContaining({ id: hl.id })])
    expect(again.note(hl.id)).toBe('from the editor')
    await again.close()
  })

  it('setNote_ItsHighlightNotStoredYet_KeptAndUnsaved_WrittenByTheNextStore', async () => {
    const { open, seen } = await opened()
    const s = open()
    await s.restore()
    await s.loadHighlights()
    s.setNote(hl.id, 'early')
    await s.flush()
    // No row yet: kept in memory, said as unsaved.
    expect(s.note(hl.id)).toBe('early')
    expect(seen.statuses[seen.statuses.length - 1]).toBe('unsaved')
    s.store(entry(pos, [hl]))
    await s.flush()
    expect(seen.statuses[seen.statuses.length - 1]).toBe('saved')
    await s.close()
    const again = open()
    await again.restore()
    await again.loadHighlights()
    expect(again.note(hl.id)).toBe('early')
    await again.close()
  })

  it('close_HighlightsNotReadYet_NoReadStarted', async () => {
    const { open, storage } = await opened()
    const read = vi.spyOn(storage, 'readStore')
    const s = open()
    await s.restore()
    await s.close(entry(pos))
    // The restore's read only: a highlights read on close would draw nothing.
    expect(read).toHaveBeenCalledTimes(1)
  })

  describe('a sync pass while the book is open', () => {
    const ok = (body: unknown, status = 200): Answer => ({ status, body })
    const serverBook = (id: string, fileId: string) => ({
      id, title: 'T', author: null, tags: [], hasCover: false, revision: 1, createdAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-10T00:00:00Z', removedAt: null,
      currentFile: { id: fileId, sha256: SHA, byteSize: 10, originalName: 'b.epub', format: 'epub', hasContent: false, contentRemovedAt: null, isCurrent: true },
    })
    const OTHER = 'epubcfi(/6/20!/4/2/1:0)'
    const serverState = (bookId: string, fileId: string, revision: number, cfi = CFI, at = pos.at) => ({
      bookId, fileId, currentLocator: { version: 1, scheme: 'epub-cfi', value: cfi, quote: pos.quote }, bookFraction: 0.8,
      frontierLocator: null, frontierFraction: null, completedAt: null, clientRecordedAt: new Date(at).toISOString(),
      updatedAt: '2026-11-10T00:00:01Z', revision, resetRevision: null,
    })
    const routes = (r: Record<string, Answer[]>) => fakeV2({
      'GET /status': [ok({ maxPartBytes: 1024 })], 'GET /library/changes': feed(), 'GET /reading/changes': feed(), 'GET /annotations/changes': feed(), 'GET /vocabulary/changes': feed(), ...r,
    }, V2)
    /** A pass as the app asks one (no reader of its own): the mounted reader takes the open book's part. */
    const appPass = (lib: LocalLibrary) => syncLibrary(lib, { userId: 'u1', newId, reader: () => null, guest: false })

    beforeEach(() => initApi({ baseUrl: 'http://api', getAccessToken: async () => 't', onUnauthorized: async () => null }))

    async function pushed() {
      const o = await opened()
      await o.lib.writeEntry(SHA, entry(pos), newId)
      routes({ [`GET /books/by-sha256/${SHA}`]: [{ status: 404 }], [`PUT /books/${o.bookId}`]: [ok(serverBook(o.bookId, o.fileId), 201)], [`PUT /books/${o.bookId}/reading-state`]: [ok(serverState(o.bookId, o.fileId, 1))] })
      expect(await appPass(o.lib)).toBe('done')
      return o
    }

    // #2126: after a sign-in again, the library comes back in passes and the drafts wait for their highlights.
    it('draft_ItsHighlightComesWithAPassWhileTheBookIsOpen_TheNoteIsBack_NothingSaidToBeDeleted', async () => {
      const draft = { account: 'u1', book: SHA, id: hl.id, note: 'waited', base: null, at: 0 }
      store.set('reader.noteDrafts', JSON.stringify([draft]))
      const { lib, open, bookId, fileId } = await pushed()
      const conflicts: unknown[] = []
      const s = open({ onNoteConflicts: (l: unknown[]) => conflicts.push(...l) })
      await s.restore()
      await s.loadHighlights()
      expect(s.note(hl.id)).toBeNull()
      const form = { id: hl.id, bookId, fileId, selectedText: 'It was', noteText: null, color: 'yellow', locator: { version: 1, scheme: 'epub-cfi', value: hl.cfi, quote: hl.quote },
        createdAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-10T00:00:00Z', deletedAt: null, revision: 1 }
      routes({ 'GET /annotations/changes': feed(form) })
      await appPass(lib)
      await vi.waitFor(() => expect(s.note(hl.id)).toBe('waited'))
      expect(conflicts).toEqual([])
    })

    it('draft_StillTypedWhenAPassEnds_NotWritten_CancelTakesItBack', async () => {
      const { lib, open } = await pushed()
      const s = open()
      await s.restore()
      await s.loadHighlights()
      s.store(entry(pos, [hl]))
      await s.flush()
      s.draft(hl.id, 'half', null)
      routes({})
      await appPass(lib)
      await s.flush()
      expect((await lib.notes(SHA)).known.get(hl.id)).toBeNull()
      s.draft(hl.id, null, null)
      expect(JSON.parse(store.get('reader.noteDrafts')!)).toEqual([])
    })

    it('pull_ANewerPlaceElsewhere_OfferedNotApplied', async () => {
      const { lib, open, seen, bookId, fileId } = await pushed()
      const s = open()
      await s.restore()
      routes({ 'GET /reading/changes': feed(serverState(bookId, fileId, 2, OTHER, NOW)) })
      await appPass(lib)
      expect(seen.offers).toEqual([expect.objectContaining({ cfi: OTHER })])
      // The reader is never moved: the place here stays ours.
      expect(positionOf(await lib.readEntry(SHA))).toMatchObject({ cfi: CFI })
      await s.close()
    })

    it('pull_BeforeTheRestoreSettled_AdoptedAndRestoredThere_NoOffer', async () => {
      const { lib, open, seen, bookId, fileId } = await pushed()
      const s = open()
      // Not restored yet (Expo `place.reader()`): ADR-019 adopts the newer place, and the restore opens at it.
      routes({ 'GET /reading/changes': feed(serverState(bookId, fileId, 2, OTHER, NOW)) })
      await appPass(lib)
      expect(seen.offers).toEqual([])
      expect(positionOf(await s.restore())).toMatchObject({ cfi: OTHER })
      await s.close()
    })

    it('close_ReleasesTheReaderHost_ALaterPullOffersNothing', async () => {
      const { lib, open, seen, bookId, fileId } = await pushed()
      const s = open()
      await s.restore()
      await s.close()
      routes({ 'GET /reading/changes': feed(serverState(bookId, fileId, 2, OTHER, NOW)) })
      await appPass(lib)
      expect(seen.offers).toEqual([])
      // No reader open: the newer place is the book's now (ADR-019 adopt).
      expect(positionOf(await lib.readEntry(SHA))).toMatchObject({ cfi: OTHER })
    })
  })
})
