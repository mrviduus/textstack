import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: null as null | { id: string; isGuest?: boolean } }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('../platform', () => ({ platform: { onBackButton: () => () => {} } }))
const grants = vi.hoisted(() => ({ items: [] as { clientName: string }[] }))
vi.mock('../api/oauth', () => ({ listOAuthGrants: () => Promise.resolve(grants.items) }))

import { FeedbackHeaderButton } from './FeedbackDialog'
import { __resetAssistantGrants } from '../hooks/useAssistantLauncher'

const icon = () => screen.queryByRole('button', { name: 'profile.feedback.label' })

describe('the header feedback icon', () => {
  beforeEach(() => { __resetAssistantGrants(); localStorage.clear() })
  afterEach(() => { vi.restoreAllMocks() })

  it('is not there for a guest', () => {
    auth.user = { id: 'g', isGuest: true }
    render(<FeedbackHeaderButton />)
    expect(icon()).toBeNull()
  })

  it('with no assistant connected, opens ChatGPT with the draft, as the book Discuss does', async () => {
    auth.user = { id: 'a' }
    grants.items = []
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<FeedbackHeaderButton />)
    fireEvent.click(icon()!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'it jumps' } })
    fireEvent.click(await screen.findByRole('button', { name: 'profile.feedback.withOne' }))
    expect(new URL(open.mock.calls[0][0] as string).origin).toBe('https://chatgpt.com')
  })

  it('with Claude connected, opens claude.ai with the draft', async () => {
    auth.user = { id: 'a' }
    grants.items = [{ clientName: 'Claude' }]
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<FeedbackHeaderButton />)
    fireEvent.click(icon()!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'it jumps' } })
    fireEvent.click(await screen.findByRole('button', { name: 'profile.feedback.withOne' }))
    const url = new URL(open.mock.calls[0][0] as string)
    expect(url.origin + url.pathname).toBe('https://claude.ai/new')
    expect(url.searchParams.get('q')).toContain('"it jumps"')
    expect(screen.getByRole('status')).toHaveTextContent('profile.feedback.opened')
  })

  it('with both connected and none chosen, asks which one', async () => {
    auth.user = { id: 'a' }
    grants.items = [{ clientName: 'Claude' }, { clientName: 'ChatGPT' }]
    render(<FeedbackHeaderButton />)
    fireEvent.click(icon()!)
    fireEvent.click(await screen.findByRole('button', { name: 'profile.feedback.withAssistant' }))
    expect(screen.getByRole('menuitem', { name: 'library.assistant.chatgpt' })).toBeInTheDocument()
  })

  it('opens the sheet for an account, and the text stays when the sheet closes by mistake', () => {
    auth.user = { id: 'a' }
    render(<FeedbackHeaderButton />)
    fireEvent.click(icon()!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'The list jumps' } })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(icon()!)
    expect(screen.getByRole('textbox')).toHaveValue('The list jumps')
  })
})
