import { expect, it, vi } from 'vitest'

const on = vi.hoisted(() => ({}) as Record<string, (e?: unknown) => void>)
const remove = vi.hoisted(() => vi.fn())
const shell = vi.hoisted(() => ({
  appUpdate: vi.fn(async () => ({ state: 'available', version: 130 })),
  addListener: vi.fn(async (n: string, h: (e?: unknown) => void) => { on[n] = h; return { remove } }),
}))
vi.mock('./shell', () => ({ Shell: shell }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async (n: string, h: () => void) => { on[n] = h; return { remove } } } }))
import { appUpdate } from './appUpdate'

it('watch_TellsNowAtEachEventAndOnResume_KeepsTheVersion_StopsAtTheEnd', async () => {
  const handler = vi.fn()
  const stop = appUpdate.watch(handler)
  await vi.waitFor(() => expect(handler).toHaveBeenLastCalledWith({ state: 'available', version: 130 }))
  on.appUpdate({ state: 'downloading' })
  expect(handler).toHaveBeenLastCalledWith({ state: 'downloading', version: 130 })

  shell.appUpdate.mockResolvedValueOnce({ state: 'ready', version: 130 })
  on.resume()
  await vi.waitFor(() => expect(handler).toHaveBeenLastCalledWith({ state: 'ready', version: 130 }))

  stop()
  on.appUpdate({ state: 'none' })
  expect(handler).toHaveBeenCalledTimes(3)
  await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(2))
})

it('watch_LateOrMissingAnswer_KeepsTheEvent', async () => {
  let answer = (_: { state: string; version: number }) => {}
  shell.appUpdate.mockImplementationOnce(() => new Promise((r) => { answer = r }))
  const handler = vi.fn()
  const stop = appUpdate.watch(handler)
  on.appUpdate({ state: 'ready' })
  answer({ state: 'available', version: 130 })
  await vi.waitFor(() => expect(handler).toHaveBeenLastCalledWith({ state: 'ready', version: 130 }))

  shell.appUpdate.mockRejectedValueOnce(new Error('offline'))
  on.resume()
  await new Promise((r) => setTimeout(r))
  expect(handler).toHaveBeenCalledTimes(2)
  stop()
})
