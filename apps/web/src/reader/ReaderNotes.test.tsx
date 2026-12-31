import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { Checkpoint, MapChapter } from '@textstack/shared'
import { ReaderNotes } from './ReaderNotes'

vi.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

const toc: MapChapter[] = [
  { key: 'toc-0', title: 'The Pond', depth: 0, fraction: 0, section: 1 },
  { key: 'toc-1', title: 'The Woods', depth: 0, fraction: 0.4, section: 2 },
]
const checkpoint = (id: string, topic: string, chapterKey: string | null): Checkpoint => ({
  id, bookId: 'b1', chapterKey, topic, readerThoughts: [], assistantSuggestions: [], conclusions: ['x'], openQuestions: [], language: 'en', createdAt: '2026-12-01T00:00:00Z',
})
const checkpoints = [checkpoint('c1', 'About the woods', 'toc-1'), checkpoint('c2', 'About the book', null)]

describe('ReaderNotes', () => {
  it('thisChapter_OnlyTheNotesOfTheChapterTheReaderIsIn', () => {
    render(<ReaderNotes toc={toc} currentKey="toc-1" insights={[]} checkpoints={checkpoints} online />)
    expect(screen.getByText('About the woods')).toBeInTheDocument()
    expect(screen.queryByText('About the book')).toBeNull()
  })

  it('wholeBook_TheBookFirstThenEachChapter', () => {
    render(<ReaderNotes toc={toc} currentKey="toc-1" insights={[]} checkpoints={checkpoints} online />)
    fireEvent.click(screen.getByRole('button', { name: 'reader.notes.wholeBook' }))
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['library.notes.wholeBook', 'The Woods'])
  })

  it('aChapterWithNoNotes_SaysSo', () => {
    render(<ReaderNotes toc={toc} currentKey="toc-0" insights={[]} checkpoints={checkpoints} online />)
    expect(screen.getByText('reader.notes.chapterEmpty')).toBeInTheDocument()
  })

  it('aFriendsNotes_OnTheirChapter_WithTheFriendsName', () => {
    const friend = { name: 'Vasyl', notes: [
      { id: 'n1', chapterKey: 'toc-1', text: 'Dark here', source: 'reader', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'n2', chapterKey: 'toc-0', text: 'Still water', source: 'mcp', createdAt: '2026-12-01T00:00:00Z' },
    ] }
    render(<ReaderNotes toc={toc} currentKey="toc-1" insights={[]} checkpoints={[]} online friend={friend} />)
    expect(screen.getByText('Dark here').closest('li')).toHaveTextContent('library.grants.from')
    expect(screen.queryByText('Still water')).toBeNull()
    expect(screen.queryByText('library.notes.yours')).toBeNull()
  })

  it('offline_SaysSoAndAsksNothing', () => {
    render(<ReaderNotes toc={toc} currentKey="toc-1" insights={[]} checkpoints={checkpoints} online={false} />)
    expect(screen.getByText('reader.notes.offline')).toBeInTheDocument()
    expect(screen.queryByText('About the woods')).toBeNull()
  })
})

describe('ReaderNotes before the chapters are in', () => {
  it('notesButNoChaptersYet_SaysTheyLoad_NotThatThereAreNone', () => {
    render(<ReaderNotes toc={[]} currentKey="toc-1" insights={[]} checkpoints={checkpoints} online />)
    expect(screen.getByText('reader.notes.loading')).toBeInTheDocument()
    expect(screen.queryByText('reader.notes.chapterEmpty')).toBeNull()
  })
})
