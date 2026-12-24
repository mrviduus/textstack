import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getBookWords = vi.fn()
vi.mock('../../../api/vocabulary', () => ({ getBookWords: (id: string) => getBookWords(id) }))
let online = true
vi.mock('../../../hooks/useOnline', () => ({ useOnline: () => online }))

import { BookReview } from '../BookReview'

// #2113: the Review tab says what is there, and offers a review only when there is one.
const word = (id: string, retired = false) => ({ id, word: id, retired })
const show = () => render(<MemoryRouter><BookReview bookId="bk" reviewPath="/en/vocabulary/review" /></MemoryRouter>)

describe('BookReview', () => {
  beforeEach(() => { online = true })

  it('saved words: their number and the review of this book', async () => {
    getBookWords.mockResolvedValue([word('pond'), word('woods', true)])
    show()
    expect(await screen.findByText('2 words')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review words' })).toHaveAttribute('href', '/en/vocabulary/review?book=bk')
  })

  it('only words the reader knows: no review', async () => {
    getBookWords.mockResolvedValue([word('pond', true)])
    show()
    expect(await screen.findByText('You know all these words.')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('no words, and no network: each says so', async () => {
    getBookWords.mockResolvedValue([])
    show().unmount()
    show()
    expect(await screen.findByText(/No saved words from this book yet/)).toBeInTheDocument()
    getBookWords.mockRejectedValue(new Error('down'))
    show()
    expect(await screen.findByText(/The review needs the network/)).toBeInTheDocument()
  })
})
