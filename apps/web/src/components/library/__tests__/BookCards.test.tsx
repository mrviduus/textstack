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

import { ApiError } from '@textstack/shared'
import { BookCards } from '../BookCards'

// ADR-040: the reader writes flashcards about a book in its Review tab.
const card = (id: string, more = {}) => ({ id, bookId: 'bk', chapterKey: null, question: `${id}?`, answer: `${id}.`, source: 'reader', retiredAt: null, revision: 3, ...more })
const page = () => <MemoryRouter><BookCards bookId="bk" chapters={[{ key: 'toc-1', title: 'One' }]} reviewPath="/en/vocabulary/review" /></MemoryRouter>
const staleAt = (revision: number) => Object.assign(Object.create(ApiError.prototype), { status: 409, body: { code: 'stale_revision', revision } })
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

  it('a card of the assistant says so, and the reader\'s own does not', async () => {
    api.listCards.mockResolvedValue([card('mine'), card('theirs', { source: 'mcp' })])
    render(page())
    expect((await screen.findByText('theirs?')).closest('li')).toHaveTextContent('From the assistant')
    expect(screen.getByText('mine?').closest('li')).not.toHaveTextContent('From the assistant')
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

  it('another device changed the card: the text stays, and the next save replaces the stored card', async () => {
    api.listCards.mockResolvedValue([card('old')])
    api.saveCard.mockRejectedValueOnce(staleAt(7)).mockImplementation(async (_b, id, c) => card(id, c))
    render(page())
    fireEvent.click(within((await screen.findByText('old?')).closest('li')!).getByRole('button', { name: 'Edit', hidden: true }))
    // The card in the form cannot be deleted under it.
    expect(screen.queryByRole('button', { name: 'Delete', hidden: true })).toBeNull()
    write('Question', 'mine?')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Save again to replace it')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('button', { name: 'Add a flashcard' })
    expect(api.saveCard.mock.calls.map((c) => [c[2].question, c[2].expectedRevision])).toEqual([['mine?', 3], ['mine?', 7]])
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
