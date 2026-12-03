import { act, render, screen } from '@testing-library/react'
import { lazy, Suspense, type ReactElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const seam = vi.hoisted(() => ({ appStarted: vi.fn() }))
vi.mock('../platform', () => ({ platform: seam }))

import { ErrorBoundary } from './ErrorBoundary'
import { AppStarted } from './AppStarted'

/** A lazy route screen: it loads when the test resolves `load`. */
function lazyScreen(screenFn: () => ReactElement) {
  let load!: () => void
  const loaded = new Promise<void>((resolve) => { load = resolve })
  const Screen = lazy(() => loaded.then(() => ({ default: screenFn })))
  return { Screen, load: () => act(async () => { load(); await loaded }) }
}

beforeEach(() => seam.appStarted.mockClear())
afterEach(() => vi.restoreAllMocks())

it('says nothing while the lazy screen loads, and says the app started when the screen shows', async () => {
  const { Screen, load } = lazyScreen(() => <p>library</p>)
  render(<ErrorBoundary><Suspense fallback={null}><Screen /><AppStarted /></Suspense></ErrorBoundary>)
  expect(seam.appStarted).not.toHaveBeenCalled()

  await load()
  expect(screen.getByText('library')).toBeTruthy()
  expect(seam.appStarted).toHaveBeenCalledTimes(1)
})

it('says nothing when the lazy screen throws and the error boundary shows its fallback', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { Screen, load } = lazyScreen(() => { throw new Error('render failed') })
  render(<ErrorBoundary><Suspense fallback={null}><Screen /><AppStarted /></Suspense></ErrorBoundary>)

  await load()
  expect(seam.appStarted).not.toHaveBeenCalled()
})
