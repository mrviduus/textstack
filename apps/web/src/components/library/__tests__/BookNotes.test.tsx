import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { BookInsight, MapChapter } from '@textstack/shared'
import { BookNotes } from '../BookNotes'

// #2111: the note form keeps what the reader typed; a group of the Notes tab opens its chapter.
const toc: MapChapter[] = [{ key: 'toc-0', title: 'The Pond', depth: 0, fraction: 0 }, { key: 'toc-1', title: 'The Woods', depth: 0, fraction: 0.4 }]
const own = { id: 'n1', source: 'reader', chapterSlug: 'toc-1', chapterTitle: 'The Woods', question: null, text: 'Read it again.', updatedAt: '2026-12-01T00:00:00Z' } as unknown as BookInsight

const show = () => {
  const save = vi.fn(async () => {})
  render(<MemoryRouter><BookNotes toc={toc} insights={[own]} checkpoints={[]} readerBase="/en/library/my/bk" edit={{ save, remove: vi.fn() }} /></MemoryRouter>)
  return save
}
const text = () => screen.getByRole('textbox', { name: 'Your note' })
const about = (value: string) => fireEvent.change(screen.getByRole('combobox', { name: 'About' }), { target: { value } })

describe('BookNotes', () => {
  it('the typed text goes to a chapter with no note, and comes back after a chapter with one', () => {
    const save = show()
    fireEvent.click(screen.getByRole('button', { name: 'Write a note' }))
    fireEvent.change(text(), { target: { value: 'A thought' } })
    about('toc-1')
    expect(text()).toHaveValue('Read it again.')
    about('')
    expect(text()).toHaveValue('A thought')
    about('toc-0')
    expect(text()).toHaveValue('A thought')
    // Moved, not copied: a longer text goes back with the reader, and no old copy stays behind.
    about('')
    fireEvent.change(text(), { target: { value: 'A longer thought' } })
    about('toc-0')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(save).toHaveBeenCalledWith('toc-0', 'A longer thought')
  })

  it('the title of a group opens its chapter', () => {
    show()
    expect(screen.getByRole('link', { name: 'The Woods' })).toHaveAttribute('href', '/en/library/my/bk/read?chapter=toc-1')
  })
})
