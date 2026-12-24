// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@textstack/shared'
import { createLocalLibrary, type LocalLibrary } from './localLibrary'
import { memoryDb } from './sqliteShim'

// The device library is a real one over node:sqlite; the server (the web calls), the session and the files are faked.
let lib: LocalLibrary
let token: string | null = 'at'
let mayList = true
let server: { books: () => Promise<unknown[]>; book?: () => Promise<unknown> } = { books: async () => [] }
/** What the shared client throws when the request never reached the server. */
const offline = () => Object.assign(new ApiError(0, 'Failed to fetch'), { isNetworkError: true })

vi.mock('./api', () => ({
  APP_HEADERS: {},
  getAccessToken: async () => token,
  freshAccessToken: async () => token,
  onUnauthorized: async () => (token = 'at-2'),
}))
/** The session of the library sync ended (a sign-out). */
let sessions = 0
vi.mock('./syncClient', () => ({ resetSince: () => { const at = sessions; return () => sessions !== at }, startSyncProbe: async () => ({ enabled: true, maxPartBytes: 1000 }) }))
/** The server's part of a book's page: its chapters and the reading state. */
let serverPart: () => Promise<unknown> = async () => { throw offline() }
let sent: { url: string; auth: string | null }[] = []
vi.mock('../../api/sync', async (original) => ({
  ...(await original<object>()),
  chaptersAndState: () => serverPart(),
  // The web upload sequence, reduced to one part: the sender is what this tests.
  uploadBook: async (file: File, _max: number, sendPart: (url: string, part: Blob, onLoaded: (n: number) => void) => Promise<void>) => {
    await sendPart('http://api/me/v2/books/b/files/f/parts/0', file, () => {})
    return { userBookId: 'b', jobId: '', status: 'Ready' }
  },
}))
/** What reached the server, in order. */
let calls: string[] = []
vi.mock('./account', () => ({ storedUser: async () => ({ id: 'u1', isGuest: false }) }))
vi.mock('./librarySync', () => ({ syncLibrary: async () => { calls.push('push'); return 'done' } }))
vi.mock('./imageSrc', () => ({ keptCoverUrl: async () => 'kept' }))
vi.mock('./deviceDownload', () => ({ deleteBook: vi.fn(async () => {}), retainBook: vi.fn(async () => true) }))
vi.mock('./deviceLibrary', () => ({
  deviceLocalLibrary: () => lib,
  deviceRemovals: async () => new Set((await lib.outbox('removal')).map((i) => i.target)),
  signedOutMayList: async () => mayList,
}))
vi.mock('../../api/userBooks', async (original) => ({
  countTags: (await original<typeof import('../../api/userBooks')>()).countTags,
  markUserBookComplete: async () => 'done',
  setUserBookDescription: async (id: string, description: string) => {
    syncStore.books.set(id, { ...syncStore.books.get(id)!, description, revision: 2 })
    return description
  },
  getUserBooks: () => server.books(),
  getUserBook: async () => { if (server.book) return server.book(); throw offline() },
  unmarkUserBookComplete: async () => { calls.push('unmark'); return 'done' },
  bulkFinishUserBooks: async (ids: string[]) => { calls.push('unmark'); return { succeeded: ids, failed: [] } },
  getUserTags: async () => { throw offline() },
  RATE_LIMIT_WAIT_MS: 0,
}))

const { library } = await import('./library')
const { syncStore } = await import('../../api/sync')
const { deleteBook, retainBook } = await import('./deviceDownload')

const SHA = 'ab'.repeat(32)
async function bookOnDevice() {
  let n = 0
  await lib.addOpened({ sha256: SHA, size: 10, title: 'Dune', author: 'Herbert', originalName: 'dune.epub', format: 'epub' }, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`)
  return (await lib.books())[0].id
}

describe('the Android library (server online, the device offline)', () => {
  afterEach(() => vi.unstubAllGlobals())
  beforeEach(() => {
    lib = createLocalLibrary(memoryDb())
    token = 'at'
    mayList = true
    server = { books: async () => [] }
  })

  it('getUserBooks_Online_TheServerListWithoutBooksDeletedHere', async () => {
    const id = await bookOnDevice()
    server = { books: async () => [{ id, title: 'Dune' }, { id: 'b2', title: 'Emma' }] }
    await lib.removeBook(id)
    expect((await library.getUserBooks()).map((b) => b.id)).toEqual(['b2'])
  })

  it('getUserBooks_FinishedHereAndNotSentYet_ListedAsFinished', async () => {
    const id = await bookOnDevice()
    const at = '2026-12-22T10:00:00.000Z'
    server = {
      books: async () => [{ id, title: 'Dune', completedAt: null }, { id: 'b2', title: 'Emma', completedAt: null }],
      book: async () => ({ id, title: 'Dune', completedAt: null }),
    }
    await lib.finish(SHA, at)
    expect((await library.getUserBooks()).map((b) => b.completedAt)).toEqual([at, null])
    expect((await library.getUserBook(id)).completedAt).toBe(at)
  })

  it.each([
    ['one book', (id: string) => library.unmarkUserBookComplete(id)],
    ['many books', (id: string) => library.bulkFinishUserBooks([id], false)],
  ])('markUnfinished_%s_FinishNotSentYet_SentFirstThenGoneFromThisDeviceToo', async (_name, unmark) => {
    const id = await bookOnDevice()
    server = { books: async () => [{ id, title: 'Dune', completedAt: null }] }
    await lib.finish(SHA, '2026-12-22T10:00:00.000Z')
    calls = []
    await unmark(id)
    expect(calls).toEqual(['push', 'unmark'])
    expect((await library.getUserBooks()).map((b) => b.completedAt)).toEqual([null])
    expect((await lib.state(id))!.completed_at).toBeNull()
  })

  it('getUserBooks_Offline_TheBooksOnThisDevice', async () => {
    const id = await bookOnDevice()
    server = { books: async () => { throw offline() } }
    const books = await library.getUserBooks()
    expect(books).toMatchObject([{ id, title: 'Dune', status: 'Ready', slug: '' }])
  })

  it('getUserBooks_ServerFails_TheErrorIsTheCallers', async () => {
    server = { books: async () => { throw Object.assign(new Error('boom'), { status: 500 }) } }
    await expect(library.getUserBooks()).rejects.toThrow('boom')
  })

  it('getUserBooks_NoSession_DeviceBooksOnlyWhileNoSignOutWipeIsOwed', async () => {
    const id = await bookOnDevice()
    token = null
    expect((await library.getUserBooks()).map((b) => b.id)).toEqual([id])
    mayList = false
    expect(await library.getUserBooks()).toEqual([])
  })

  it('getUserBook_Offline_TheDeviceDetail_NotHereNotFound', async () => {
    const id = await bookOnDevice()
    expect(await library.getUserBook(id)).toMatchObject({ id, title: 'Dune', status: 'Ready', hasFile: true })
    // Not "gone": the server did not say so.
    await expect(library.getUserBook('elsewhere')).rejects.toSatisfy((e: { status?: number; message: string }) => e.message === 'Book not found' && e.status === undefined)
  })

  it('getUserBook_ServerError_TheDeviceCopy_SignedOutWithAWipeOwedNotFound', async () => {
    const id = await bookOnDevice()
    expect(await library.getUserBook(id)).toMatchObject({ id })
    token = null
    mayList = false
    await expect(library.getUserBook(id)).rejects.toThrow('Book not found')
  })

  it('uploadUserBook_APartRefused401_RefreshedAndSentAgainWithTheBearer', async () => {
    sent = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).Authorization ?? null
      sent.push({ url, auth })
      return new Response(null, { status: auth === 'Bearer at-2' ? 200 : 401 })
    }))
    await library.uploadUserBook(new File([new Uint8Array(3)], 'b.epub'))
    expect(sent.map((s) => s.auth)).toEqual(['Bearer at', 'Bearer at-2'])
  })

  it.each([
    ['a dropped connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 503 (nginx limit)', async () => new Response(null, { status: 503 })],
    ['a 429 (after the wait)', async () => new Response(null, { status: 429 })],
  ])('uploadUserBook_APartFailsOnce_%s_SentAgainAndTheUploadGoesOn', async (_, fail) => {
    let parts = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/parts/') && parts++ === 0 ? fail() : new Response(null, { status: 200 }))))
    await expect(library.uploadUserBook(new File([new Uint8Array(3)], 'b.epub'))).resolves.toBeTruthy()
    expect(parts).toBe(2)
  })

  it('uploadUserBook_Done_TheBookIsKeptOnThisDeviceForTheReader_AFailureIsNotTheUploads', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })))
    vi.mocked(retainBook).mockClear().mockRejectedValueOnce(new Error('disk full'))
    const result = await library.uploadUserBook(new File([new Uint8Array(3)], 'b.epub'))
    expect(vi.mocked(retainBook)).toHaveBeenCalledWith(result.userBookId, expect.any(Function))
  })

  it('bulkDeleteUserBooks_EachOffTheDeviceFirst_OneFailsTheRestGo', async () => {
    vi.mocked(deleteBook).mockClear().mockImplementation(async (id: string) => { if (id === 'b2') throw new Error('disk busy') })
    expect(await library.bulkDeleteUserBooks(['b1', 'b2', 'b3'])).toEqual({ succeeded: ['b1', 'b3'], failed: [{ id: 'b2', reason: 'disk busy' }] })
    expect(vi.mocked(deleteBook)).toHaveBeenCalledTimes(3)
  })

  it('getUserTags_Offline_None', async () => {
    expect(await library.getUserTags()).toEqual([])
  })
})

describe('the Library reads the database of the phone (#2084)', () => {
  const EMMA = {
    id: 'b2', title: 'Emma', author: 'Austen', language: 'en', description: null, genre: null, publishedYear: null, tags: ['Classics'], checkpointSavingEnabled: false,
    hasCover: true, coverVersion: '7', revision: 1, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', removedAt: null, sharedBy: null,
    currentFile: { id: 'f2', sha256: '12'.repeat(32), byteSize: 10, originalName: 'e.epub', format: 'epub', pageCount: null, hasToc: true, isCurrent: true, hasContent: true, createdAt: '2026-12-01T00:00:00Z', contentRemovedAt: null, chapterCount: 5 },
  }
  let db: ReturnType<typeof memoryDb>
  let asked = 0
  /** What a full pass leaves: the owner, the feeds and the mark that they were read to the end. */
  const fullSync = async (books: object[] = [EMMA]) => {
    await lib.setAccount('u1')
    await lib.applyBooks(books as never, 'c1')
    await lib.setShelfPulled()
  }
  beforeEach(() => {
    db = memoryDb()
    lib = createLocalLibrary(db)
    token = 'at'
    mayList = true
    asked = 0
    server = { books: async () => { asked++; return [] } }
    syncStore.reset()
  })

  it('shows every book with its place, its shelf and its cover, and does not ask the server', async () => {
    const id = await bookOnDevice()
    await fullSync()
    await lib.applyStates([{ bookId: 'b2', fileId: 'f2', revision: 1, currentLocator: { version: 1, scheme: 'epub-cfi', value: 'epubcfi(/6/2)', quote: 'q' }, bookFraction: 0.4, completedAt: null, clientRecordedAt: '2026-12-02T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z' }] as never, () => null)

    expect(await library.getUserBooks()).toMatchObject([
      { id, title: 'Dune', onDevice: true, status: 'Ready' },
      { id: 'b2', title: 'Emma', onDevice: false, status: 'Ready', chapterCount: 5, progressPercent: 0.4, coverPath: expect.stringContaining('/books/b2/cover?v=7') },
    ])
    expect(await library.getUserTags()).toEqual([{ tag: 'Classics', count: 1 }])
    expect(asked).toBe(0)
    // The page of a book does not pull the library again.
    expect(syncStore.books.get('b2')).toMatchObject({ title: 'Emma' })
  })

  it('asks the server until the first full sync ends', async () => {
    await lib.setAccount('u1')
    await lib.applyBooks([EMMA] as never, 'c1')
    await library.getUserBooks()
    expect(asked).toBe(1)
  })

  it('asks the server when the database is of another account', async () => {
    await fullSync()
    await lib.setAccount('somebody else')
    await library.getUserBooks()
    expect(asked).toBe(1)
  })

  it('hides a book deleted here, and a book removed on the server', async () => {
    const id = await bookOnDevice()
    await fullSync()
    await lib.removeBook(id)
    await lib.applyBooks([{ ...EMMA, removedAt: '2026-12-03T00:00:00Z' }] as never)
    expect(await library.getUserBooks()).toEqual([])
  })

  it('with no session shows only the books on this device', async () => {
    const id = await bookOnDevice()
    await fullSync()
    token = null
    expect((await library.getUserBooks()).map((b) => b.id)).toEqual([id])
  })

  it('shows "finished", "unfinished" and a new description at once', async () => {
    await fullSync()
    const emma = async () => (await library.getUserBooks())[0]
    await library.getUserBooks()
    await library.markUserBookComplete('b2')
    expect((await emma()).completedAt).not.toBeNull()
    await library.bulkFinishUserBooks(['b2'], false)
    expect((await emma()).completedAt).toBeNull()
    await library.bulkFinishUserBooks(['b2'], true)
    expect((await emma()).completedAt).not.toBeNull()
    await library.setUserBookDescription('b2', 'Mine')
    expect((await emma()).description).toBe('Mine')
  })

  describe('the page of a book (#2088)', () => {
    const CHAPTERS = [{ chapterKey: 'toc-0', chapterNumber: 0, title: 'One', depth: 0, fraction: 0 }, { chapterKey: 'toc-1', chapterNumber: 1, title: 'Two', depth: 0, fraction: 0.5 }]
    const state = (more: object = {}) => ({ bookId: 'b2', fileId: 'f2', revision: 1, currentLocator: { version: 1, scheme: 'epub-cfi', value: 'epubcfi(/6/2)', quote: 'q' }, bookFraction: 0.4, frontierFraction: 0.6, completedAt: null, clientRecordedAt: '2026-12-02T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z', ...more })
    const never = () => new Promise<never>(() => {})
    /** The page as it shows before the server answers. */
    const atOnce = (id: string) => new Promise<{ page: object; waiting: boolean }>((resolve, reject) => {
      library.getUserBook(id, (page, waiting) => resolve({ page, waiting })).catch(reject)
    })
    beforeEach(async () => {
      server.book = async () => { asked++; throw offline() }
      serverPart = async () => [CHAPTERS, state()]
      await fullSync()
      await lib.applyStates([state()] as never, () => null)
    })

    it('shows before the server answers; the first time its chapters still wait', async () => {
      serverPart = never
      const { page, waiting } = await atOnce('b2')
      expect(page).toMatchObject({ id: 'b2', title: 'Emma', hasFile: true, fileId: 'f2', atFraction: 0.4, chapters: [] })
      expect(waiting).toBe(true)
      expect(asked).toBe(0)
    })

    it('a book with no chapters does not wait for them again', async () => {
      serverPart = async () => [[], state()]
      await library.getUserBook('b2')
      expect((await atOnce('b2')).waiting).toBe(false)
    })

    it('keeps the chapters and the furthest place, and shows them at once the next time', async () => {
      expect(await library.getUserBook('b2')).toMatchObject({ chapters: [{ slug: 'toc-0' }, { slug: 'toc-1' }], atFraction: 0.4, frontierFraction: 0.6 })
      serverPart = never
      expect(await atOnce('b2')).toMatchObject({ waiting: false, page: { chapters: [{ title: 'One' }, { title: 'Two' }], frontierFraction: 0.6 } })
    })

    it('with no network shows the kept page, also of a book that is not downloaded', async () => {
      await library.getUserBook('b2')
      serverPart = async () => { throw offline() }
      expect(await library.getUserBook('b2')).toMatchObject({ title: 'Emma', chapters: [{ title: 'One' }, { title: 'Two' }] })
    })

    it('the place and the finish of the phone win over an older answer of the server', async () => {
      await library.markUserBookComplete('b2')
      serverPart = async () => [CHAPTERS, state({ bookFraction: 0.1, completedAt: null })]
      expect(await library.getUserBook('b2')).toMatchObject({ atFraction: 0.4, completedAt: expect.any(String) })
    })

    it('a new file of the book: the chapters and the place of the old file do not show', async () => {
      await library.getUserBook('b2')
      await lib.applyBooks([{ ...EMMA, currentFile: { ...EMMA.currentFile, id: 'f3' } }] as never)
      serverPart = never
      expect(await atOnce('b2')).toMatchObject({ waiting: true, page: { chapters: [], atFraction: null, frontierFraction: null } })
    })

    it('a book that the server does not have any more is not found', async () => {
      serverPart = async () => { throw Object.assign(new Error('gone'), { status: 404 }) }
      await expect(library.getUserBook('b2')).rejects.toMatchObject({ status: 404 })
    })

    it('a sign-out while the server answers: nothing of the book is kept', async () => {
      serverPart = async () => { sessions++; return [CHAPTERS, state()] }
      await library.getUserBook('b2')
      expect(await lib.contents('f2')).toBeNull()
    })

    it('the chapters go with the book, and with the account', async () => {
      await library.getUserBook('b2')
      await lib.removeBook('b2')
      expect(await lib.contents('f2')).toBeNull()
      await lib.keepContents('f2', { chapters: [], frontierFraction: null })
      await lib.forgetServerState('u2', false)
      expect(await lib.contents('f2')).toBeNull()
    })
  })

  it('opens the page of a book that the server does not have yet from the device', async () => {
    const id = await bookOnDevice()
    await fullSync()
    server.book = async () => { throw Object.assign(new Error('no such book'), { status: 404 }) }
    expect(await library.getUserBook(id)).toMatchObject({ id, title: 'Dune' })
  })

  it('a description saved here keeps the chapter count, which only the feed names', async () => {
    await fullSync()
    await library.getUserBooks()
    const { chapterCount: _, ...answered } = EMMA.currentFile
    syncStore.books.set('b2', { ...EMMA, currentFile: answered } as never)
    await library.setUserBookDescription('b2', 'Mine')
    expect((await library.getUserBooks())[0]).toMatchObject({ description: 'Mine', chapterCount: 5 })
  })

  it('an older bundle ran after a rollback and moved the cursor: the library is pulled again', async () => {
    await fullSync()
    await lib.applyBooks([], 'c2')
    lib = createLocalLibrary(db)
    expect(await lib.cursor('library')).toBe('c2')
    // The older bundle keeps no card, and moves only the cursor it knows.
    await db.execAsync("UPDATE meta SET value = 'c3' WHERE key = 'cursor:library'")
    lib = createLocalLibrary(db)
    expect(await lib.cursor('library')).toBeNull()
    await library.getUserBooks()
    expect(asked).toBe(1)
  })

  it("a guest's finished book stays finished under the account that once marked it unfinished", async () => {
    const id = await bookOnDevice()
    await lib.applyBooks([{ ...EMMA, id, currentFile: { ...EMMA.currentFile, sha256: SHA } }] as never, 'c1')
    await lib.finishedOnServer(id, '2026-12-01T00:00:00.000Z')
    await lib.forgetServerState('u1', false)
    await fullSync([{ ...EMMA, id, currentFile: { ...EMMA.currentFile, sha256: SHA } }])
    await lib.applyStates([{ bookId: id, fileId: 'f2', revision: 5, resetRevision: 5, currentLocator: { version: 1, scheme: 'epub-cfi', value: 'epubcfi(/6/2)', quote: 'q' }, bookFraction: 0, completedAt: null, clientRecordedAt: '2026-11-02T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z' }] as never, () => null)
    expect((await library.getUserBooks()).find((b) => b.id === id)!.completedAt).not.toBeNull()
  })

  it('a book never opened, finished here, then marked unfinished on another device: unfinished here too', async () => {
    await fullSync()
    await library.markUserBookComplete('b2')
    await lib.applyStates([{ bookId: 'b2', fileId: 'f2', revision: 2, resetRevision: 2, currentLocator: { version: 1, scheme: 'epub-cfi', value: 'epubcfi(/6/2)', quote: 'q' }, bookFraction: 0, completedAt: null, clientRecordedAt: '2026-12-02T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z' }] as never, () => null)
    expect((await library.getUserBooks())[0].completedAt).toBeNull()
  })

  it('a database that cannot be read never hides the answer of the server', async () => {
    await fullSync()
    server = { books: async () => [{ id: 'b2', title: 'Emma' }], book: async () => ({ id: 'b2', title: 'Emma' }) }
    const broken = async () => { throw new Error('database is locked') }
    lib = { ...lib, shelf: broken, book: broken, finishedOnServer: broken }
    expect(await library.getUserBooks()).toMatchObject([{ id: 'b2' }])
    expect(await library.getUserBook('b2')).toMatchObject({ title: 'Emma' })
    expect(await library.markUserBookComplete('b2')).toBe('done')
  })

  it('a book removed on the server, its file still here: only in the list with no session', async () => {
    const id = await bookOnDevice()
    await fullSync([{ ...EMMA, id: 'dune', currentFile: { ...EMMA.currentFile, sha256: SHA } }])
    await lib.applyBooks([{ ...EMMA, id: 'dune', removedAt: '2026-12-03T00:00:00Z', currentFile: { ...EMMA.currentFile, sha256: SHA } }] as never)
    expect(id).not.toBe('dune')
    expect(await library.getUserBooks()).toEqual([])
    token = null
    expect((await library.getUserBooks()).map((b) => b.id)).toEqual(['dune'])
  })

  it('a database from before the update pulls the library again, and asks the server until then', async () => {
    await fullSync()
    await db.execAsync('UPDATE books SET card = NULL')
    lib = createLocalLibrary(db)
    expect(await lib.cursor('library')).toBeNull()
    await library.getUserBooks()
    expect(asked).toBe(1)
    await fullSync()
    lib = createLocalLibrary(db)
    expect(await lib.cursor('library')).toBe('c1')
    expect((await library.getUserBooks()).map((b) => b.title)).toEqual(['Emma'])
    expect(asked).toBe(1)
  })
})
