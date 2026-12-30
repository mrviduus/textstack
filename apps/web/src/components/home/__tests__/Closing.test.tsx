import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'

let reportProgress: (percent: number) => void = () => {}
const uploadUserBook = vi.fn((_file: File, onProgress: (percent: number) => void) => {
  reportProgress = onProgress
  return new Promise(() => {})
})

vi.mock('../../../platform', () => ({ platform: { library: { uploadUserBook: (f: File, p: (n: number) => void) => uploadUserBook(f, p) } } }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('../../../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'en' }) }))
vi.mock('../../LocalizedLink', () => ({ LocalizedLink: ({ children }: { children: unknown }) => children }))
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false, ensureSession: async () => {} }) }))

import { Closing } from '../Closing'

describe('The end of the landing page', () => {
  afterEach(() => cleanup())

  it('upload from the home page shows the percent sent', async () => {
    render(<Closing />)
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(3)], 'b.epub')], configurable: true })
    fireEvent.change(input)

    expect(await screen.findByText('guest.uploading')).toBeTruthy()
    act(() => reportProgress(42.9))
    expect(screen.getByText('guest.uploading 42%')).toBeTruthy()
  })
})
