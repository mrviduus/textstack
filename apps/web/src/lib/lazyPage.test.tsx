import { cleanup, render, screen } from '@testing-library/react'
import { Suspense } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { holdReload, lazyPage, preloadPages, reloadPage } from './lazyPage'

const Library = () => <h1>Library</h1>
const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
const page = (entry: string) => `<div id="root"></div><script type="module" crossorigin src="${entry}"></script>`

function open(load: () => Promise<React.ComponentType>) {
  const Page = lazyPage(load)
  render(<ErrorBoundary><Suspense fallback={null}><Page /></Suspense></ErrorBoundary>)
}

describe('a screen whose file does not load', () => {
  const reload = vi.spyOn(reloadPage, 'now').mockImplementation(() => {})
  const site = vi.fn()
  beforeEach(() => {
    document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>'
    reload.mockClear()
    site.mockReset()
    vi.stubGlobal('fetch', site)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.head.innerHTML = '' })

  const errorShows = async () => {
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
  }

  it('asks nothing when the file is there', async () => {
    open(() => Promise.resolve(Library))
    expect(await screen.findByText('Library')).toBeInTheDocument()
    expect(site).not.toHaveBeenCalled()
  })

  it('reloads with no error screen when the site has a new version', async () => {
    site.mockResolvedValue(new Response(page('/assets/index-new.js')))
    open(gone)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Something went wrong')).toBeNull()
  })

  it('shows the error screen when the version is the same: no reload loop', async () => {
    site.mockResolvedValue(new Response(page('/assets/index-old.js')))
    open(gone)
    await errorShows()
  })

  it('shows the error screen with no network: the reader keeps the app', async () => {
    site.mockRejectedValue(new TypeError('Failed to fetch'))
    open(gone)
    await errorShows()
  })

  it('does not reload when the reader went to another screen before the answer', async () => {
    let answer = (_: Response) => {}
    site.mockReturnValue(new Promise<Response>((r) => { answer = r }))
    open(gone)
    await vi.waitFor(() => expect(site).toHaveBeenCalled())
    window.history.pushState(null, '', '/en/about')
    answer(new Response(page('/assets/index-new.js')))
    await errorShows()
  })

  it('does not reload while a book uploads', async () => {
    site.mockResolvedValue(new Response(page('/assets/index-new.js')))
    let done = () => {}
    const upload = holdReload(new Promise<void>((r) => { done = r }))
    open(gone)
    await errorShows()
    done()
    await upload
  })

  // Last: the failure stays in the module.
  it('reloads when the load ahead failed: the browser can keep the failure', async () => {
    site.mockImplementation(async () => new Response(page('/assets/index-old.js')))
    preloadPages() // the screens of the tests above, some with no file
    await Promise.resolve()
    open(gone)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })
})
