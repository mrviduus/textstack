import { beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  cancel: vi.fn(async () => {}),
  schedule: vi.fn(async () => ({ notifications: [] })),
}))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: plugin }))

import { readSettings, vocabReminder } from './vocabReminder'

const TEXT = { title: 'Time to review', body: 'Your words wait.' }

describe('the daily vocabulary reminder', () => {
  beforeEach(() => {
    localStorage.clear()
    Object.values(plugin).forEach((f) => f.mockClear())
    plugin.checkPermissions.mockResolvedValue({ display: 'granted' })
  })

  it('is off until the reader turns it on, and a damaged choice reads as off', () => {
    expect(vocabReminder.get()).toEqual({ enabled: false, hour: 19, minute: 0 })
    expect(readSettings('{"enabled":"yes","hour":99}')).toEqual({ enabled: false, hour: 19, minute: 0 })
    expect(readSettings('not json')).toEqual({ enabled: false, hour: 19, minute: 0 })
  })

  it('turned on: one notification at that time every day, not exact, in place of the old one', async () => {
    expect(await vocabReminder.set({ enabled: true, hour: 8, minute: 0 }, TEXT)).toBe(true)
    // The same id replaces the old schedule: no cancel, so a failed schedule leaves the old reminder.
    expect(plugin.cancel).not.toHaveBeenCalled()
    const [{ notifications }] = plugin.schedule.mock.calls[0] as unknown as [{ notifications: Record<string, unknown>[] }]
    expect(notifications).toHaveLength(1)
    expect(notifications[0]).toMatchObject({ title: 'Time to review', schedule: { on: { hour: 8, minute: 0 } }, isExactNotification: false })
    expect(vocabReminder.get()).toEqual({ enabled: true, hour: 8, minute: 0 })
  })

  it('the reader refuses notifications: nothing is scheduled or stored', async () => {
    plugin.checkPermissions.mockResolvedValue({ display: 'prompt' })
    plugin.requestPermissions.mockResolvedValue({ display: 'denied' })
    expect(await vocabReminder.set({ enabled: true, hour: 8, minute: 0 }, TEXT)).toBe(false)
    expect(plugin.schedule).not.toHaveBeenCalled()
    expect(vocabReminder.get().enabled).toBe(false)
  })

  it('the permission was taken away while the reminder was on: a change turns the stored choice off', async () => {
    await vocabReminder.set({ enabled: true, hour: 19, minute: 0 }, TEXT)
    plugin.checkPermissions.mockResolvedValue({ display: 'denied' })
    plugin.requestPermissions.mockResolvedValue({ display: 'denied' })
    expect(await vocabReminder.set({ enabled: true, hour: 8, minute: 0 }, TEXT)).toBe(false)
    expect(vocabReminder.get()).toEqual({ enabled: false, hour: 8, minute: 0 })
    // The reminder that was scheduled does not stay behind an "off" switch.
    expect(plugin.cancel).toHaveBeenCalledOnce()
  })

  it('turned off: the notification is cancelled, with no question about the permission', async () => {
    await vocabReminder.set({ enabled: true, hour: 8, minute: 0 }, TEXT)
    plugin.checkPermissions.mockClear()
    plugin.schedule.mockClear()
    expect(await vocabReminder.set({ enabled: false, hour: 8, minute: 0 }, TEXT)).toBe(true)
    expect(plugin.checkPermissions).not.toHaveBeenCalled()
    expect(plugin.schedule).not.toHaveBeenCalled()
    expect(plugin.cancel).toHaveBeenCalledOnce()
    expect(vocabReminder.get()).toEqual({ enabled: false, hour: 8, minute: 0 })
  })
})
