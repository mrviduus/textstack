import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ listCards: vi.fn(), saveCard: vi.fn(), deleteCard: vi.fn() }))
vi.mock('@textstack/shared', async (original) => {
  const real = await original<typeof import('@textstack/shared')>()
  return { ...real, questionCardsApi: { ...real.questionCardsApi, ...api } }
})
let online = true
vi.mock('../../../hooks/useOnline', () => ({ useOnline: () => online }))

import { BookCards } from '../BookCards'

// ADR-040: the reader writes flashcards about a book in its Review tab.
const card = (id: string, more = {}) => ({ id, bookId: 'bk', chapterKey: null, question: `${id}?`, answer: `${id}.`, retiredAt: null, revision: 3, ...more })
const page = () => <MemoryRouter><BookCards bookId="bk" chapters={[{ key: 'toc-1', title: 'One' }]} reviewPath="/en/vocabulary/review" /></MemoryRouter>
const write = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('BookCards', () => {
  beforeEach(() => {
    online = true
    vi.clearAllMocks()
    api.listCards.mockResolvedValue([])
  })

  it('a new card: a save that failed keeps the text, and the next one saves the same card', async () => {
    api.saveCard.mockRejectedValueOnce(new Error('down')).mockImplementation(async (_b, id, c) => card(id, c))
    render(page())
    fireEvent.click(screen.getByRole('button', { name: 'Add a flashcard' }))
    write('Question', ' Why idempotency? ')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    write('Answer', 'No second charge.')
    write('About', 'toc-1')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('not saved')
    expect(screen.getByLabelText('Answer')).toHaveValue('No second charge.')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('link', { name: 'Review flashcards' })).toHaveAttribute('href', '/en/vocabulary/review?book=bk&cards=1')
    expect(screen.getByText('Why idempotency?')).toBeInTheDocument()
    const [first, second] = api.saveCard.mock.calls
    expect(second).toEqual(first)
    expect(first[2]).toEqual({ chapterKey: 'toc-1', question: 'Why idempotency?', answer: 'No second charge.', expectedRevision: undefined })
  })

  it('an edit names the revision it read, and a delete asks first', async () => {
    api.listCards.mockResolvedValue([card('old'), card('known', { retiredAt: '2026-01-01T00:00:00Z' })])
    api.saveCard.mockImplementation(async (_b, id, c) => card(id, c))
    api.deleteCard.mockResolvedValue(undefined)
    render(page())
    const item = async (text: string) => within((await screen.findByText(text)).closest('li')!)
    fireEvent.click((await item('old?')).getByRole('button', { name: 'Edit', hidden: true }))
    write('Question', 'new?')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('new?')
    expect(api.saveCard.mock.calls[0].slice(1)).toEqual(['old', expect.objectContaining({ question: 'new?', expectedRevision: 3 })])

    fireEvent.click((await item('new?')).getByRole('button', { name: 'Delete', hidden: true }))
    expect(api.deleteCard).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('group', { name: 'Delete this flashcard? You cannot undo this.', hidden: true })).getByRole('button', { name: 'Delete', hidden: true }))
    await waitFor(() => expect(screen.queryByText('new?')).toBeNull())
    // Only a card that the reader knows is left.
    expect(screen.getByText('You know all these flashcards.')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('no network: nothing to show, but an open form keeps its text', () => {
    const { rerender } = render(page())
    fireEvent.click(screen.getByRole('button', { name: 'Add a flashcard' }))
    write('Question', 'typed')
    online = false
    rerender(page())
    expect(screen.getByLabelText('Question')).toHaveValue('typed')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Flashcards')).toBeNull()
  })
})
