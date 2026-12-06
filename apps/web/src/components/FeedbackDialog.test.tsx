import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: null as null | { id: string; isGuest?: boolean } }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('../platform', () => ({ platform: { onBackButton: () => () => {} } }))

import { FeedbackHeaderButton } from './FeedbackDialog'

const icon = () => screen.queryByRole('button', { name: 'profile.feedback.label' })

describe('the header feedback icon', () => {
  it('is not there for a guest', () => {
    auth.user = { id: 'g', isGuest: true }
    render(<FeedbackHeaderButton />)
    expect(icon()).toBeNull()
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
