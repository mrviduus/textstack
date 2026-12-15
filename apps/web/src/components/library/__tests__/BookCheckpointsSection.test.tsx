import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

const listCheckpoints = vi.fn()
vi.mock('@textstack/shared', async (orig) => ({
  ...(await orig<typeof import('@textstack/shared')>()),
  syncApi: { listCheckpoints: (id: string) => listCheckpoints(id) },
}))
vi.mock('../../../hooks/useTranslation', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}))

import { BookCheckpointsSection, useCheckpoints } from '../BookCheckpointsSection'

/** The section as the book page uses it: the checkpoints from the hook. */
const Section = ({ bookId }: { bookId: string }) => <BookCheckpointsSection checkpoints={useCheckpoints(bookId)} />

const checkpoint = (over: Record<string, unknown> = {}) => ({
  id: 'c1', bookId: 'b1', chapterKey: null, topic: 'Who controls the past', readerThoughts: ['The records change daily.'],
  assistantSuggestions: [], conclusions: ['Memory is power.'], openQuestions: [], language: 'en',
  createdAt: '2026-12-07T10:00:00Z', ...over,
})

afterEach(() => { cleanup(); listCheckpoints.mockReset() })

describe('BookCheckpointsSection', () => {
  it('shows nothing when the assistant saved no checkpoint into the book', async () => {
    listCheckpoints.mockResolvedValue([])
    const { container } = render(<Section bookId="b1" />)
    await vi.waitFor(() => expect(listCheckpoints).toHaveBeenCalledWith('b1'))
    expect(container.querySelector('section')).toBeNull()
  })

  it('shows each checkpoint with its date and topic, and only the sections that have text', async () => {
    listCheckpoints.mockResolvedValue([checkpoint()])
    render(<Section bookId="b1" />)
    expect(await screen.findByText('Who controls the past')).toBeInTheDocument()
    expect(screen.getByText('2026-12-07')).toBeInTheDocument()
    expect(screen.getByText('library.checkpoints.readerThoughts')).toBeInTheDocument()
    expect(screen.getByText('Memory is power.')).toBeInTheDocument()
    expect(screen.queryByText('library.checkpoints.openQuestions')).toBeNull()
  })

  it('shows nothing when the list fails to load', async () => {
    listCheckpoints.mockRejectedValue(new Error('offline'))
    const { container } = render(<Section bookId="b1" />)
    await vi.waitFor(() => expect(listCheckpoints).toHaveBeenCalled())
    expect(container.querySelector('section')).toBeNull()
  })
})
