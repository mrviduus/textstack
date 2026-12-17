import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const api = vi.hoisted(() => ({ getBookInsights: vi.fn(), saveNote: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), insightsApi: api }))
vi.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

import { ChapterNoteSheet } from './ChapterNote'

const note = (source: string, chapterSlug: string | null, text: string) => ({ id: text, source, chapterSlug, text })

describe('ChapterNoteSheet (#1960)', () => {
  it('open_TheReaderHasANoteOnTheChapter_TheFormHoldsItAndSaveEditsIt', async () => {
    // The assistant's insight and a note on another chapter never fill the form: only the reader's own on this one.
    api.getBookInsights.mockResolvedValue([note('mcp', 'toc-0', 'theirs'), note('reader', null, 'whole'), note('reader', 'toc-0', 'mine')])
    api.saveNote.mockResolvedValue({})
    const onSaved = vi.fn()
    render(<ChapterNoteSheet chapter={{ bookId: 'b1', chapterKey: 'toc-0', title: 'The Pond' }} onClose={() => {}} onSaved={onSaved} />)

    const box = await screen.findByRole('textbox', { name: 'library.notes.text' })
    expect(box).toHaveValue('mine')
    expect(api.getBookInsights).toHaveBeenCalledWith('b1', true)

    fireEvent.change(box, { target: { value: 'mine, edited ' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.saveNote).toHaveBeenCalledWith('b1', 'toc-0', 'mine, edited')
  })

  it('open_TheNotesCannotLoad_NoFormSaysSo', async () => {
    // No form over an unknown note: a blind save would replace it.
    api.getBookInsights.mockRejectedValue(new Error('offline'))
    render(<ChapterNoteSheet chapter={{ bookId: 'b1', chapterKey: 'toc-0', title: 'The Pond' }} onClose={() => {}} onSaved={() => {}} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('v2Reader.noteLoadFailed')
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
