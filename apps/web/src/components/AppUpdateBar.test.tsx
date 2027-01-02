import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppUpdate } from '../platform'

const play = vi.hoisted(() => ({
  tell: (_: unknown) => {},
  stop: vi.fn(),
  start: vi.fn(async () => {}),
  restart: vi.fn(async () => {}),
}))
vi.mock('../platform', () => ({
  platform: { appUpdate: { watch: (h: (u: unknown) => void) => { play.tell = h; return play.stop }, start: play.start, restart: play.restart } },
}))
import { AppUpdateBar } from './AppUpdateBar'

const say = (state: AppUpdate['state'], version = 130) => act(() => play.tell({ state, version }))

describe('AppUpdateBar', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

  it('noNewerVersion_ShowsNothing', () => {
    const { container, unmount } = render(<AppUpdateBar />)
    say('none')
    expect(container).toBeEmptyDOMElement()
    unmount()
    expect(play.stop).toHaveBeenCalled()
  })

  it('newerVersion_UpdateThenRestart', () => {
    render(<AppUpdateBar />)
    say('available')
    fireEvent.click(screen.getByRole('button', { name: 'Update' }))
    expect(play.start).toHaveBeenCalledOnce()
    say('downloading')
    expect(screen.getByRole('status')).toHaveTextContent('Downloading')
    expect(screen.queryByRole('button')).toBeNull()
    say('ready')
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }))
    expect(play.restart).toHaveBeenCalledOnce()
  })

  it('notNow_HidesThisVersionOnly_AndNeverADownloadedOne', () => {
    const first = render(<AppUpdateBar />)
    say('available')
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(first.container).toBeEmptyDOMElement()
    first.unmount()

    render(<AppUpdateBar />)
    say('available')
    expect(screen.queryByRole('status')).toBeNull()
    say('ready')
    expect(screen.getByRole('button', { name: 'Restart' })).toBeVisible()
    say('available', 131)
    expect(screen.getByRole('button', { name: 'Update' })).toBeVisible()
  })

  it('startFails_SaysSo_AndOffersAgain', async () => {
    play.start.mockRejectedValueOnce(new Error('no'))
    render(<AppUpdateBar />)
    say('available')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Update' })) })
    expect(screen.getByRole('status')).toHaveTextContent('did not work')
    expect(screen.getByRole('button', { name: 'Update' })).toBeVisible()
  })

  it('restartFails_KeepsRestart_AlsoAfterNotNow', async () => {
    localStorage.setItem('app-update:later', '130')
    play.restart.mockRejectedValueOnce(new Error('no'))
    render(<AppUpdateBar />)
    say('ready')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Restart' })) })
    expect(screen.getByRole('status')).toHaveTextContent('did not work')
    expect(screen.getByRole('button', { name: 'Restart' })).toBeEnabled()
  })

  it('downloadFails_UnknownVersion_StillShows', () => {
    render(<AppUpdateBar />)
    say('failed', 0)
    expect(screen.getByRole('status')).toHaveTextContent('did not work')
  })

  it('secondTapWhilePlayAnswers_StartsOneUpdate', async () => {
    let answer = () => {}
    play.start.mockImplementationOnce(() => new Promise<void>((r) => { answer = r }))
    render(<AppUpdateBar />)
    say('available')
    const button = screen.getByRole('button', { name: 'Update' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(play.start).toHaveBeenCalledOnce()
    await act(async () => answer())
    expect(button).toBeEnabled()
  })
})
