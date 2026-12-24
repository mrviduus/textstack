import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type User = { id: string; email: string; name: string | null; isGuest?: boolean }
const auth = vi.hoisted(() => ({ user: null as User | null, isLoading: false, logout: vi.fn(), openAuthModal: vi.fn() }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../components/auth/ProfileModal', () => ({ ProfileEditor: ({ children }: { children: React.ReactNode }) => <div>the profile form{children}</div> }))
vi.mock('../components/auth/GuestDeleteDialog', () => ({ GuestDeleteDialog: () => <div>delete guest data?</div> }))
vi.mock('../components/FeedbackDialog', () => ({ FeedbackDialog: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>the feedback form</button> }))
vi.mock('../components/SeoHead', () => ({ SeoHead: () => null }))

import { ProfilePage } from './ProfilePage'

const open = () => render(<MemoryRouter initialEntries={['/en/profile']}><ProfilePage /></MemoryRouter>)

describe('the Profile page', () => {
  beforeEach(() => {
    auth.user = null
    auth.isLoading = false
    auth.logout.mockReset()
    auth.openAuthModal.mockReset()
    localStorage.clear()
  })

  it('with no session offers to sign in, and still has the theme and the legal pages', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(auth.openAuthModal).toHaveBeenCalledWith('login')
    expect(screen.queryByText('the profile form')).toBeNull()
    expect(screen.getByRole('link', { name: /privacy/i })).toHaveAttribute('href', expect.stringContaining('/privacy'))
    expect(screen.getByRole('link', { name: /help/i })).toHaveAttribute('href', 'https://docs.textstack.app/help/')
    expect(screen.queryByRole('link', { name: /highlights/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /sign out/i })).toBeNull()
  })

  it('shows nothing of the sign-in block while the session check runs', () => {
    auth.isLoading = true
    open()
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  })

  it('for an account shows the profile, its pages and sign-out', () => {
    auth.user = { id: 'u1', email: 'ann@example.com', name: 'Ann' }
    open()
    expect(screen.getByText('the profile form')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /highlights/i })).toHaveAttribute('href', expect.stringContaining('/highlights'))
    auth.logout.mockResolvedValue(true)
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }))
    expect(auth.logout).toHaveBeenCalledOnce()
  })

  it('for an account, Send feedback opens the feedback form (#2101)', () => {
    auth.user = { id: 'u1', email: 'ann@example.com', name: 'Ann' }
    open()
    expect(screen.queryByText('the feedback form')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }))
    fireEvent.click(screen.getByText('the feedback form'))
    expect(screen.queryByText('the feedback form')).toBeNull()
  })

  it.each([
    ['a guest', { id: 'g1', email: 'guest-1@guest.local', name: null, isGuest: true }],
    ['no session', null],
  ])('with %s has no Send feedback: it needs an account', (_, user) => {
    auth.user = user
    open()
    expect(screen.queryByRole('button', { name: 'Send feedback' })).toBeNull()
  })

  it('says so when the sign-out did not happen (the Android app keeps books that are not on the server)', async () => {
    auth.user = { id: 'u1', email: 'ann@example.com', name: 'Ann' }
    auth.logout.mockResolvedValue(false)
    open()
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not work/i)
  })

  it('for a guest explains the guest session; the way out is the deletion of the guest data, not sign-out', () => {
    auth.user = { id: 'g1', email: 'guest-1@guest.local', name: null, isGuest: true }
    open()
    fireEvent.click(screen.getByRole('button', { name: /create free account/i }))
    expect(auth.openAuthModal).toHaveBeenCalledWith('register')
    expect(screen.queryByRole('button', { name: /sign out/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /delete guest data/i }))
    expect(screen.getByText('delete guest data?')).toBeInTheDocument()
  })

  it('the theme: Light, Dark, and Auto goes back to the system', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Auto' }))
    expect(localStorage.getItem('textstack-theme')).toBeNull()
    expect(document.documentElement).not.toHaveClass('dark')
  })
})
