import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { BookWord, MapChapter } from '@textstack/shared'
import { ReaderWords } from './ReaderWords'

vi.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

const toc: MapChapter[] = [
  { key: 'toc-0', title: 'The Pond', depth: 0, fraction: 0, section: 1 },
  { key: 'toc-1', title: 'The Woods', depth: 0, fraction: 0.4, section: 2 },
]
const word = (id: string, chapterKeys: string[]): BookWord => ({ id, word: id, translation: `${id}-uk`, definition: null, sentence: null, contextualTranslation: null, chapterKey: chapterKeys[0] ?? null, chapterKeys, retired: false })
const words = [word('pond', ['toc-0']), word('woods', ['toc-1']), word('older', [])]

describe('ReaderWords', () => {
  it('thisChapter_TheWordsSavedFromIt', () => {
    render(<ReaderWords toc={toc} currentKey="toc-0" words={words} failed={false} />)
    expect(screen.getByText('pond')).toBeInTheDocument()
    expect(screen.queryByText('woods')).toBeNull()
    expect(screen.queryByText('older')).toBeNull()
  })

  it('wholeBook_AllOfThem_AWordWithNoChapterToo', () => {
    render(<ReaderWords toc={toc} currentKey="toc-0" words={words} failed={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'reader.notes.wholeBook' }))
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('.reader-words__word')?.textContent)).toEqual(['pond', 'woods', 'older'])
  })

  it('notRead_SaysSo', () => {
    render(<ReaderWords toc={toc} currentKey="toc-0" words={null} failed />)
    expect(screen.getByText('reader.words.failed')).toBeInTheDocument()
  })
})
