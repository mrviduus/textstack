import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: null as null | { id: string; isGuest?: boolean } }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('../platform', () => ({ platform: { onBackButton: () => () => {}, haptic: () => {} } }))
const grants = vi.hoisted(() => ({ items: [] as { clientName: string }[] }))
vi.mock('../api/oauth', () => ({ listOAuthGrants: () => Promise.resolve(grants.items) }))
const post = vi.hoisted(() => vi.fn())
vi.mock('@textstack/shared', async (orig) => {
  const real = await orig<typeof import('@textstack/shared')>()
  return { ...real, feedbackApi: { send: post } }
})

import { ApiError } from '@textstack/shared'
import { FeedbackHeaderButton } from './FeedbackDialog'
import { __resetAssistantGrants } from '../hooks/useAssistantLauncher'

const icon = () => screen.queryByRole('button', { name: 'profile.feedback.label' })
const openForm = () => { render(<FeedbackHeaderButton />); fireEvent.click(icon()!) }
const form = () => within(screen.getByRole('dialog'))
const words = () => form().getByRole('textbox')
const write = (value: string) => fireEvent.change(words(), { target: { value } })
const bug = () => form().getByRole('button', { name: 'profile.feedback.bug' })
const idea = () => form().getByRole('button', { name: 'profile.feedback.idea' })
const send = () => form().getByRole('button', { name: /^profile\.feedback\.(send|sending)$/ })
const close = () => fireEvent.click(form().getByRole('button', { name: 'common.close' }))
const assistant = async () => {
  const b = form().getByRole('button', { name: 'profile.feedback.withAssistant' })
  await waitFor(() => expect(b).toBeEnabled())
  return b
}

beforeEach(async () => {
  __resetAssistantGrants()
  localStorage.clear()
  auth.user = { id: 'a' }
  grants.items = []
  post.mockReset().mockResolvedValue({ number: 1, url: '' })
})
/** The draft lives as long as the page: a successful send is what clears it. */
afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  post.mockReset().mockResolvedValue({ number: 1, url: '' })
  openForm()
  write('clear')
  fireEvent.click(send())
  await form().findByRole('status')
  cleanup()
})

describe('the feedback form', () => {
  it('has no icon for a guest', () => {
    auth.user = { id: 'g', isGuest: true }
    render(<FeedbackHeaderButton />)
    expect(icon()).toBeNull()
    auth.user = { id: 'a' }
  })

  it('sends the words as they are when the reader chose no category', async () => {
    openForm()
    write('  The list jumps ')
    fireEvent.click(send())
    expect(await form().findByRole('status')).toHaveTextContent('profile.feedback.sent')
    expect(post).toHaveBeenCalledExactlyOnceWith('The list jumps', 'web')
  })

  it('puts the category before the words, and a second tap takes the category away', async () => {
    openForm()
    write('The list jumps')
    fireEvent.click(idea())
    fireEvent.click(bug())
    expect(idea()).toHaveAttribute('aria-pressed', 'false')
    expect(bug()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(bug())
    expect(bug()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(bug())
    fireEvent.click(send())
    await form().findByRole('status')
    expect(post).toHaveBeenCalledExactlyOnceWith('Bug: The list jumps', 'web')
  })

  it('asks for words when there are none, sends nothing, and the message goes when the reader writes', () => {
    openForm()
    write('   ')
    fireEvent.click(send())
    expect(form().getByRole('alert')).toHaveTextContent('profile.feedback.empty')
    expect(words()).toHaveFocus()
    expect(words()).toHaveAttribute('aria-invalid', 'true')
    expect(post).not.toHaveBeenCalled()
    write('it jumps')
    expect(form().queryByRole('alert')).toBeNull()
  })

  it('sends once when the reader taps twice, and stays open and locked until the answer', async () => {
    let answer = () => {}
    post.mockReturnValue(new Promise<void>((r) => { answer = r }))
    openForm()
    write('it jumps')
    fireEvent.click(send())
    fireEvent.click(send())
    fireEvent.submit(words().closest('form')!)
    expect(send()).toHaveTextContent('profile.feedback.sending')
    expect(words()).toHaveAttribute('readonly')
    close()
    await act(async () => { answer() })
    expect(form().getByRole('status')).toHaveTextContent('profile.feedback.sent')
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('keeps the words and the category when the send fails, and the next send works', async () => {
    post.mockRejectedValueOnce(new ApiError(502, 'x'))
    openForm()
    write('it jumps')
    fireEvent.click(bug())
    fireEvent.click(send())
    expect(await form().findByRole('alert')).toHaveTextContent('profile.feedback.failed')
    expect(words()).toHaveValue('it jumps')
    expect(bug()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(send())
    expect(await form().findByRole('status')).toHaveTextContent('profile.feedback.sent')
  })

  it('says to come back later when the reader sent the most a day allows', async () => {
    post.mockRejectedValueOnce(new ApiError(429, 'x'))
    openForm()
    write('it jumps')
    fireEvent.click(send())
    expect(await form().findByRole('alert')).toHaveTextContent('profile.feedback.limit')
  })

  it('keeps the draft and the category when the form closes, and starts empty after a send', async () => {
    openForm()
    write('The list jumps')
    fireEvent.click(idea())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(icon()!)
    expect(words()).toHaveValue('The list jumps')
    expect(idea()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(send())
    await form().findByRole('status')
    const done = form().getByRole('button', { name: 'profile.feedback.done' })
    expect(done).toHaveFocus()
    fireEvent.click(done)
    fireEvent.click(icon()!)
    expect(words()).toHaveValue('')
    expect(idea()).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('writing it with the assistant', () => {
  it('with none connected, opens ChatGPT with the draft, as the book Discuss does', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    openForm()
    write('it jumps')
    fireEvent.click(await assistant())
    expect(new URL(open.mock.calls[0][0] as string).origin).toBe('https://chatgpt.com')
  })

  it('with Claude connected, opens claude.ai with the draft and the category', async () => {
    grants.items = [{ clientName: 'Claude' }]
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    openForm()
    write('a shelf for poems')
    fireEvent.click(idea())
    fireEvent.click(await assistant())
    const url = new URL(open.mock.calls[0][0] as string)
    expect(url.origin + url.pathname).toBe('https://claude.ai/new')
    expect(url.searchParams.get('q')).toContain('"a shelf for poems"')
    expect(url.searchParams.get('q')).toContain('share an idea')
    expect(form().getByRole('status')).toHaveTextContent('profile.feedback.opened')
  })

  it('with both connected and none chosen, asks which one, and the choice opens it', async () => {
    grants.items = [{ clientName: 'Claude' }, { clientName: 'ChatGPT' }]
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    openForm()
    fireEvent.click(await assistant())
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'library.assistant.chatgpt' }))
    expect(new URL(open.mock.calls[0][0] as string).origin).toBe('https://chatgpt.com')
    expect(screen.queryByRole('menuitem')).toBeNull()
  })
})
