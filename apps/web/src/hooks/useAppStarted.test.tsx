import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const seam = vi.hoisted(() => ({ appStarted: vi.fn() }))
vi.mock('../platform', () => ({ platform: seam }))

import { ErrorBoundary } from '../components/ErrorBoundary'
import { useAppStarted } from './useAppStarted'

function App({ children }: { children?: ReactNode }) {
  useAppStarted()
  return <>{children}</>
}
function Crash(): never {
  throw new Error('render failed')
}

afterEach(() => vi.restoreAllMocks())

it('says the app started after the first real render', () => {
  render(<ErrorBoundary><App><p>library</p></App></ErrorBoundary>)
  expect(seam.appStarted).toHaveBeenCalledTimes(1)
})

it('says nothing when the first render throws and the error boundary shows its fallback', () => {
  seam.appStarted.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<ErrorBoundary><App><Crash /></App></ErrorBoundary>)
  expect(seam.appStarted).not.toHaveBeenCalled()
})
