import { act, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

const closeAuthModal = vi.fn()
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ showAuthModal: true, authModalView: 'login', closeAuthModal, googleReady: false, isGuest: false }),
}))

import { AuthModal } from '../AuthModal'

it('closes when the reset link of the email opens its page, and not for another page', async () => {
  const page = <AuthModal />
  const router = createMemoryRouter(
    [{ path: '/en/library', element: page }, { path: '/en/profile', element: page }, { path: '/en/reset-password', element: page }],
    { initialEntries: ['/en/library'] },
  )
  render(<RouterProvider router={router} />)
  await act(() => router.navigate('/en/profile'))
  expect(closeAuthModal).not.toHaveBeenCalled()

  await act(() => router.navigate('/en/reset-password?token=t'))
  expect(closeAuthModal).toHaveBeenCalledTimes(1)

  // A second link while the reset page is open.
  await act(() => router.navigate('/en/reset-password?token=t2'))
  expect(closeAuthModal).toHaveBeenCalledTimes(2)
})
