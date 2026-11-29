/**
 * The daily vocabulary reminder: one local notification that repeats at a time of day
 * (`@capacitor/local-notifications`). The choice is kept under the Expo app's key and shape.
 */
import type { VocabReminder, VocabReminderSettings } from '..'

const SETTINGS_KEY = 'vocab.reminder.settings'
/** One notification, one id: a new schedule replaces the old one. */
const ID = 7001
const OFF: VocabReminderSettings = { enabled: false, hour: 19, minute: 0 }

const within = (v: unknown, max: number, fallback: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : fallback

/** The stored choice; anything damaged reads as off. */
export function readSettings(raw: string | null): VocabReminderSettings {
  try {
    const p = JSON.parse(raw ?? 'null') as Partial<VocabReminderSettings> | null
    if (!p || typeof p !== 'object') return OFF
    return { enabled: p.enabled === true, hour: within(p.hour, 23, OFF.hour), minute: within(p.minute, 59, OFF.minute) }
  } catch {
    return OFF
  }
}

// The module, never the plugin: a promise resolved with a Capacitor plugin proxy calls its `then` (not a method).
const pluginModule = () => import('@capacitor/local-notifications')

export const vocabReminder: VocabReminder = {
  get: () => readSettings(localStorage.getItem(SETTINGS_KEY)),
  async set(next, text) {
    const { LocalNotifications } = await pluginModule()
    if (next.enabled) {
      let { display } = await LocalNotifications.checkPermissions()
      if (display !== 'granted') ({ display } = await LocalNotifications.requestPermissions())
      if (display !== 'granted') return false
    }
    await LocalNotifications.cancel({ notifications: [{ id: ID }] })
    if (next.enabled) {
      await LocalNotifications.schedule({
        notifications: [{
          id: ID,
          title: text.title,
          body: text.body,
          schedule: { on: { hour: next.hour, minute: next.minute }, allowWhileIdle: true },
          // Not exact: a reminder may come some minutes late, and the app asks for no exact-alarm permission.
          isExactNotification: false,
        }],
      })
    }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
    return true
  },
}
