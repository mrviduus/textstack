import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

import { DemoVideos } from '../DemoVideos'

const reader = () => screen.queryByLabelText('home.page.video')
const assistant = () => screen.queryByLabelText('mcp.demo')
const drawnPage = () => screen.queryByLabelText('home.page.label')

function network(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  act(() => { window.dispatchEvent(new Event(online ? 'online' : 'offline')) })
}

describe('DemoVideos', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('a video that fails gives its place to the fallback, and gets a new try when the network is back', () => {
    render(<DemoVideos />)
    fireEvent.error(reader()!)
    fireEvent.error(assistant()!)
    expect(drawnPage()).toBeTruthy()
    expect(reader()).toBeNull()
    expect(assistant()).toBeNull()

    network(false)
    network(true)
    expect(drawnPage()).toBeNull()
    expect(reader()).toBeTruthy()
    expect(assistant()).toBeTruthy()
  })

  it('with reduced motion the page is drawn and the assistant demo waits for the reader', () => {
    const observe = vi.fn()
    vi.stubGlobal('IntersectionObserver', class { observe = observe; disconnect() {} })
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    render(<DemoVideos />)
    expect(drawnPage()).toBeTruthy()
    expect(assistant()).toBeTruthy()
    expect(observe).not.toHaveBeenCalled()
  })
})
