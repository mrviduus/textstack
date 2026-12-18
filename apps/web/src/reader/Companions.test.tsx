import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ listCompanions: vi.fn() }))
vi.mock('@textstack/shared', async (original) => ({ ...(await original<object>()), grantsApi: api }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'anya', isGuest: false } }) }))

import { Companions } from './Companions'

describe('the top line of a shared book', () => {
  beforeEach(() => { api.listCompanions.mockReset() })

  it('shows where the owner is', async () => {
    api.listCompanions.mockResolvedValue([
      { userId: 'vasyl', name: 'Vasyl', avatarUrl: null, fraction: 0.4, updatedAt: '2026-12-03T00:00:00Z' },
      { userId: 'olha', name: 'Olha', avatarUrl: null, fraction: null, updatedAt: null },
    ])
    render(<Companions bookId="b1" />)
    expect(await screen.findByTestId('v2-companions')).toHaveTextContent(/^Vasyl reads · 40%$/)
    expect(api.listCompanions).toHaveBeenCalledWith('b1')
  })

  it('shows nothing when the call fails (offline)', async () => {
    api.listCompanions.mockRejectedValue(new Error('offline'))
    const { container } = render(<Companions bookId="b1" />)
    await new Promise((r) => setTimeout(r, 0))
    expect(api.listCompanions).toHaveBeenCalledWith('b1')
    expect(container).toBeEmptyDOMElement()
  })
})
