import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k.replace('home.page.', '') }) }))
vi.mock('../AddBook', () => ({ AddBook: () => <button>Add a book</button> }))

import { PageSpecimen } from '../PageSpecimen'

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('The page a visitor can try', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('goes from the word to the saved thought and back to the start, with no request', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { container } = render(<PageSpecimen />)
    const next = screen.getByRole('button', { name: 'startNext' })

    expect(screen.queryByRole('button', { name: 'Add a book' })).toBeNull()

    press('word')
    expect(screen.getByRole('note').textContent).toContain('popup')
    expect(container.querySelector('mark')).toBeNull()

    press('explainedNext')
    expect(screen.queryByRole('note')).toBeNull()
    expect(container.querySelector('mark')?.textContent).toContain('word')

    press('highlightedNext')
    expect(screen.getByText('answer')).toBeTruthy()

    press('discussedNext')
    expect(screen.getByText('saved')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add a book' })).toBeTruthy()
    // The same button all the way: a keyboard reader keeps the focus.
    expect(screen.getByRole('button', { name: 'savedNext' })).toBe(next)

    press('savedNext')
    expect(screen.getByText('start')).toBeTruthy()
    expect(container.querySelector('mark')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
