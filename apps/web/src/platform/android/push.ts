/**
 * Pushes for a new friend request (#1796), through Firebase Cloud Messaging (`@capacitor/push-notifications`).
 * The phone's push token goes to the API on its own sign-in (`PUT /me/v2/push-token`), so a sign-out ends the pushes.
 * The API sends to the channel `friend_requests`; a tap on the notification opens the profile, where the request is.
 */
import { friendsApi } from '@textstack/shared'
import { emitDataChange } from '../../lib/dataEvents'
import { SecureStore } from './native'

/** The channel the API names (`PushSender.FriendRequestsChannel`). */
export const CHANNEL = 'friend_requests'
// ponytail: the app has one language (en); a second one takes the language of the current path here.
const PROFILE = '/en/profile'

// The module, never the plugin: a promise resolved with a Capacitor plugin proxy calls its `then` (not a method).
const pluginModule = () => import('@capacitor/push-notifications')

/** The listeners and the channel, once per page. */
let listening: Promise<void> | null = null

function listen(): Promise<void> {
  // A failed setup is tried again at the next start of pushes, not kept for the life of the page.
  return (listening ??= (async () => {
    const { PushNotifications } = await pluginModule()
    await PushNotifications.createChannel({ id: CHANNEL, name: 'Friend requests', importance: 4, visibility: 0 })
    await PushNotifications.addListener('registration', ({ value }) => void sendToken(value))
    await PushNotifications.addListener('registrationError', (e) => console.warn('[push] no token:', e.error))
    // The plugin keeps a tap that started the app until a listener comes, so a cold start opens the profile too.
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      if (notification.data?.type === 'friend_request') openProfile()
    })
    // While the app is open, a push shows no system notification: the friends views ask the API at once, so the
    // badge and the notice come without the wait for the next poll.
    await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      if (notification.data?.type === 'friend_request') emitDataChange('friends')
    })
  })().catch((e: unknown) => { listening = null; throw e }))
}

async function sendToken(token: string): Promise<void> {
  try {
    const refresh = await SecureStore.getItemAsync('refresh_token')
    if (refresh) await friendsApi.setPushToken(token, refresh)
  } catch (e) {
    // A guest (403), or a refresh rotated the sign-in meanwhile (404): the next start sends it again.
    console.warn('[push] token not stored:', e)
  }
}

/** The profile, with the request on it: the app may come from the background with the list of before. */
function openProfile() {
  if (location.pathname !== PROFILE) {
    // As appLinks.ts: the router reads the new address on `popstate`.
    history.pushState(null, '', PROFILE)
    dispatchEvent(new PopStateEvent('popstate'))
  }
  emitDataChange('friends')
}

/**
 * Registers the phone for pushes and sends its token. `ask`: shows the permission dialog when the reader has not
 * answered yet; without it, only a phone that allowed pushes before registers. Never rejects.
 */
export async function startPush(ask: boolean): Promise<void> {
  try {
    const { PushNotifications } = await pluginModule()
    let { receive } = await PushNotifications.checkPermissions()
    // Only a reader who never answered is asked. After a "Don't allow", Android reports `prompt-with-rationale`:
    // that reader is not asked again.
    if (receive === 'prompt') {
      if (!ask) return
      ;({ receive } = await PushNotifications.requestPermissions())
    }
    if (receive !== 'granted') return
    await listen()
    // A build with no google-services.json (a local debug build) has no Firebase: register throws, no pushes.
    await PushNotifications.register()
  } catch (e) {
    console.warn('[push] off:', e)
  }
}
