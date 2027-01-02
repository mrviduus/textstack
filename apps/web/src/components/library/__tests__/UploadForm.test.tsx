import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const uploadUserBookMock = vi.fn()
const getStorageQuotaMock = vi.fn(() => Promise.resolve(null))

vi.mock('../../../api/userBooks', () => ({
  uploadUserBook: (...args: unknown[]) => uploadUserBookMock(...args),
  getStorageQuota: () => getStorageQuotaMock(),
}))
vi.mock('../../../lib/telemetry/myBooks', () => ({ emit: vi.fn() }))
vi.mock('../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}))

import { UploadForm } from '../UploadForm'

function bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

// File stub with controllable head/tail bytes.
function makeFile(name: string, head: Uint8Array, tail: Uint8Array): File {
  return {
    name,
    type: name.endsWith('.pdf') ? 'application/pdf' : '',
    size: 1234,
    slice(start?: number) {
      const chunk = typeof start === 'number' && start < 0 ? tail : head
      return { arrayBuffer: async () => chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) } as Blob
    },
  } as unknown as File
}

function pickFile(file: File) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  fireEvent.change(input)
}

describe('UploadForm', () => {
  beforeEach(() => {
    uploadUserBookMock.mockReset()
    uploadUserBookMock.mockResolvedValue({ userBookId: 'b1', hasOriginalPdf: true })
  })
  afterEach(() => cleanup())

  it('truncated pdf pick → error shown, upload not called', async () => {
    render(<UploadForm onUploadComplete={vi.fn()} />)
    pickFile(makeFile('book.pdf', bytes('%PDF-1.7'), bytes('...cut off...')))
    await waitFor(() =>
      expect(screen.getByText('upload.dropzone.truncatedPdf')).toBeInTheDocument(),
    )
    expect(uploadUserBookMock).not.toHaveBeenCalled()
  })

  it('complete pdf pick → upload called', async () => {
    render(<UploadForm onUploadComplete={vi.fn()} />)
    pickFile(makeFile('book.pdf', bytes('%PDF-1.7'), bytes('startxref 9 %%EOF')))
    await waitFor(() => expect(uploadUserBookMock).toHaveBeenCalledTimes(1))
  })

  it('epub pick → upload called (check skipped)', async () => {
    render(<UploadForm onUploadComplete={vi.fn()} />)
    pickFile(makeFile('book.epub', bytes('PK\x03\x04'), bytes('junk')))
    await waitFor(() => expect(uploadUserBookMock).toHaveBeenCalledTimes(1))
  })

  it('Drop_MobiFb2CbzOrUnsupported_UploadsTheBooksAndRefusesTheRest', async () => {
    render(<UploadForm onUploadComplete={vi.fn()} />)
    const zone = document.querySelector('.upload-section__dropzone') as HTMLElement
    const drop = (name: string) => fireEvent.drop(zone, { dataTransfer: { files: [makeFile(name, bytes('PK'), bytes('x'))] } })

    for (const name of ['novel.mobi', 'novel.fb2', 'comic.cbz']) drop(name)
    await waitFor(() => expect(uploadUserBookMock).toHaveBeenCalledTimes(3))
    expect(document.querySelector('input[type="file"]')!.getAttribute('accept')).toContain('.mobi')

    drop('notes.docx')
    await waitFor(() => expect(screen.getByText('upload.dropzone.invalid')).toBeInTheDocument())
    expect(uploadUserBookMock).toHaveBeenCalledTimes(3)
  })

  it('the wave is at the real percent, and goes down with the error when the upload fails', async () => {
    let progress: (p: number) => void = () => {}
    let fail: (e: Error) => void = () => {}
    uploadUserBookMock.mockImplementation((_f: File, onProgress: (p: number) => void) => {
      progress = onProgress
      return new Promise((_, reject) => { fail = reject })
    })
    render(<UploadForm onUploadComplete={vi.fn()} />)
    const wave = screen.getByTestId('upload-wave')
    expect(wave).not.toHaveClass('upload-wave--on')
    pickFile(makeFile('book.epub', bytes('PK'), bytes('')))
    const bar = await screen.findByRole('progressbar')
    act(() => progress(42))
    expect(bar).toHaveAttribute('aria-valuenow', '42')
    expect(wave.querySelector('.upload-wave__water')).toHaveStyle({ transform: 'translateY(58%)' })
    await act(async () => fail(new Error('No network')))
    expect(screen.getByText('No network')).toBeInTheDocument()
    expect(wave).not.toHaveClass('upload-wave--on')
    expect(wave.querySelector<HTMLElement>('.upload-wave__water')!.style.transform).toBe('')
  })
})
