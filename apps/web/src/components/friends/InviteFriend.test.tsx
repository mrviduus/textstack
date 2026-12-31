import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getInviteCode: vi.fn(), turnOffInvite: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), friendsApi: api }))

import { InviteFriend } from './InviteFriend'

describe('Invite a friend', () => {
  const writeText = vi.fn()
  beforeEach(() => {
    api.getInviteCode.mockReset().mockResolvedValue('c0de')
    api.turnOffInvite.mockReset().mockResolvedValue(undefined)
    writeText.mockReset().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
  })

  it('makes the link on the tap, copies it, and turns it off', async () => {
    render(<InviteFriend />)
    expect(api.getInviteCode).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Invite a friend' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }))
    expect(await screen.findByText('The link is copied')).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/en\/invite\/?#c0de$/))
    expect(screen.getByRole('link', { name: 'Telegram' })).toHaveAttribute('href', expect.stringContaining('%23c0de'))
    fireEvent.click(screen.getByRole('button', { name: 'Turn this link off' }))
    expect(await screen.findByText(/^The link is off/)).toBeInTheDocument()
    expect(api.turnOffInvite).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Invite a friend' })).toBeInTheDocument()
  })

  it('says when the link did not come', async () => {
    api.getInviteCode.mockRejectedValue(new Error('offline'))
    render(<InviteFriend />)
    fireEvent.click(screen.getByRole('button', { name: 'Invite a friend' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not work. Try again.')
  })
})
