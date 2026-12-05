import { beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  register: vi.fn(async () => {}),
  createChannel: vi.fn(async () => {}),
  listeners: {} as Record<string, (e: unknown) => void>,
  addListener: vi.fn(async function (this: void, name: string, fn: (e: unknown) => void) { plugin.listeners[name] = fn; return { remove: async () => {} } }),
}))
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: plugin }))
const setPushToken = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@textstack/shared', () => ({ friendsApi: { setPushToken } }))
const emitDataChange = vi.hoisted(() => vi.fn())
vi.mock('../../lib/dataEvents', () => ({ emitDataChange }))
vi.mock('./native', () => ({ SecureStore: { getItemAsync: async (k: string) => (k === 'refresh_token' ? 'refresh-1' : null) } }))

import { CHANNEL, startPush } from './push'

describe('the friend request pushes (#1796)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    plugin.checkPermissions.mockResolvedValue({ receive: 'prompt' })
    plugin.requestPermissions.mockResolvedValue({ receive: 'granted' })
  })

  it('a start asks nothing: a phone that has not answered gets no dialog and no registration', async () => {
    await startPush(false)
    expect(plugin.requestPermissions).not.toHaveBeenCalled()
    expect(plugin.register).not.toHaveBeenCalled()
  })

  it('the first friend action asks; allowed, the phone registers and its token goes to its own sign-in', async () => {
    await startPush(true)
    expect(plugin.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: CHANNEL }))
    expect(plugin.register).toHaveBeenCalledOnce()

    plugin.listeners.registration({ value: 'fcm-token' })
    await vi.waitFor(() => expect(setPushToken).toHaveBeenCalledWith('fcm-token', 'refresh-1'))
  })

  it.each(['denied', 'prompt-with-rationale'])('a reader who said no (%s) is never asked again', async (receive) => {
    plugin.checkPermissions.mockResolvedValue({ receive })
    await startPush(true)
    expect(plugin.requestPermissions).not.toHaveBeenCalled()
    expect(plugin.register).not.toHaveBeenCalled()
  })

  it('a tap on a friend request push opens the profile', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' })
    await startPush(false)
    history.replaceState(null, '', '/en/library')

    plugin.listeners.pushNotificationActionPerformed({ notification: { data: { type: 'friend_request' } } })

    expect(location.pathname).toBe('/en/profile')
    // Already on the profile when the app went to the background: its list loads again.
    expect(emitDataChange).toHaveBeenCalledWith('friends')
  })

  it('a push while the app is open makes the friends views ask again', async () => {
    plugin.checkPermissions.mockResolvedValue({ receive: 'granted' })
    await startPush(false)

    plugin.listeners.pushNotificationReceived({ data: { type: 'friend_request' } })

    expect(emitDataChange).toHaveBeenCalledWith('friends')
  })
})
