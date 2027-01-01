import { fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '@textstack/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ blockReader: vi.fn(), reportReader: vi.fn() }))
vi.mock('@textstack/shared', async (original) => {
  const shared = await original<{ friendsApi: object }>()
  return { ...shared, friendsApi: { ...shared.friendsApi, ...api } }
})

import { ReaderSafety } from './ReaderSafety'

const open = (onBlocked?: () => void) => {
  render(<ReaderSafety userId="u2" name="Anya" onBlocked={onBlocked} />)
  fireEvent.click(screen.getByRole('button', { name: 'Block or report Anya' }))
}

describe('Block or report', () => {
  beforeEach(() => {
    api.blockReader.mockReset().mockResolvedValue(undefined)
    api.reportReader.mockReset().mockResolvedValue(undefined)
  })

  it('says what a block does, blocks, closes, and the library and the friends load again', async () => {
    const [blocked, library] = [vi.fn(), vi.fn()]
    window.addEventListener('textstack:data:user-books', library)
    open(blocked)
    const button = screen.getByRole('button', { name: 'Block Anya' })
    expect(button).toHaveAccessibleDescription(/go from both libraries/)
    expect(api.blockReader).not.toHaveBeenCalled()
    fireEvent.click(button)
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.blockReader).toHaveBeenCalledWith('u2')
    expect(blocked).toHaveBeenCalledOnce()
    expect(library).toHaveBeenCalledOnce()
    window.removeEventListener('textstack:data:user-books', library)
  })

  it('sends a report with the reason and the words, and does not block', async () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Send the report' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose what is wrong first')
    fireEvent.click(screen.getByRole('radio', { name: 'They bother or insult me' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' again and again ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send the report' }))
    expect(await screen.findByRole('status')).toHaveTextContent('We have your report')
    expect(api.reportReader).toHaveBeenCalledWith('u2', 'harassment', 'again and again')
    expect(api.blockReader).not.toHaveBeenCalled()
  })

  it('keeps the words when the report does not go', async () => {
    api.reportReader.mockRejectedValue(new ApiError(503, 'report_unavailable'))
    open()
    fireEvent.click(screen.getByRole('radio', { name: 'Something else' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'my words' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send the report' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The report was not sent')
    expect(screen.getByRole('textbox')).toHaveValue('my words')
  })
})
