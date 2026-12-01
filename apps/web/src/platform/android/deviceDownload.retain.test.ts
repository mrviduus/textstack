import { describe, it, expect, vi, beforeEach } from 'vitest'

// The device library and the download are faked: this file tells when `retainBook` asks for a sync pass first.
let row: { id: string; server_file_id: string | null; has_content: number } | undefined
vi.mock('@capacitor/filesystem', () => ({ Directory: { Data: 'DATA' }, Encoding: { UTF8: 'utf8' }, Filesystem: {} }))
vi.mock('./native', () => ({ uuid: { v4: () => 'id' } }))
vi.mock('./api', () => ({ APP_HEADERS: {}, freshAccessToken: async () => 'tok' }))
vi.mock('./syncClient', () => ({ deviceUploadIo: {}, resetSince: () => () => false, sha256Of: async () => '' }))
vi.mock('./deviceLibrary', () => ({
  FILES_ROOT: 'v2',
  makeFileDirs: async () => {},
  sweepStaging: async () => {},
  deviceLocalLibrary: () => ({ book: async () => row, books: async () => [] }),
}))
vi.mock('./librarySync', () => ({ downloadBook: vi.fn(async () => true), removeLocalBook: vi.fn() }))

const { retainBook } = await import('./deviceDownload')
const { downloadBook } = await import('./librarySync')

describe('retainBook: when the device asks the server first', () => {
  beforeEach(() => vi.mocked(downloadBook).mockClear())

  // A new reader adds a first book. The first sync pass of the new session reads the book between "the book is
  // made" and "its bytes are complete". The device then knows the file, with no content: nothing to download.
  it('retainBook_TheDeviceKnowsTheFileFromBeforeItsUploadEnded_AsksTheServerAgainThenDownloads', async () => {
    row = { id: 'b', server_file_id: 'f', has_content: 0 }
    const pull = vi.fn(async () => { row!.has_content = 1 })

    await retainBook('b', pull)

    expect(pull).toHaveBeenCalledTimes(1)
    expect(pull.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(downloadBook).mock.invocationCallOrder[0])
  })

  it('retainBook_TheDeviceDoesNotKnowTheBook_AsksTheServerFirst', async () => {
    row = undefined
    const pull = vi.fn(async () => {})
    await retainBook('b', pull)
    expect(pull).toHaveBeenCalledTimes(1)
  })

  it('retainBook_TheDeviceKnowsTheCompleteFile_DownloadsWithNoPass', async () => {
    row = { id: 'b', server_file_id: 'f', has_content: 1 }
    const pull = vi.fn(async () => {})
    await retainBook('b', pull)
    expect(pull).not.toHaveBeenCalled()
    expect(downloadBook).toHaveBeenCalledTimes(1)
  })
})
