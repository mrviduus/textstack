import { useState } from 'react'
import type { VocabReminderSettings } from '../../platform'
import { platform } from '../../platform'
import { useTranslation } from '../../hooks/useTranslation'

/** The three times of day the reminder can come at: [name, hour, minute]. */
const TIMES: [string, number, number][] = [['morning', 8, 0], ['afternoon', 12, 30], ['evening', 19, 0]]
const clock = (hour: number, minute: number) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`

/**
 * The Profile page's row for the daily vocabulary reminder: a switch, and three times of day while it is on.
 * Shown where the platform has reminders (the Android app). Turning it on asks for the notification permission.
 */
export function VocabReminderRow() {
  const reminder = platform.vocabReminder
  const { t } = useTranslation()
  const [settings, setSettings] = useState<VocabReminderSettings | undefined>(() => reminder?.get())
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<'denied' | 'failed' | null>(null)
  if (!reminder || !settings) return null

  const apply = async (next: VocabReminderSettings) => {
    setBusy(true)
    setProblem(null)
    try {
      const text = { title: t('profile.vocabReminder.notificationTitle'), body: t('profile.vocabReminder.notificationBody') }
      if (await reminder.set(next, text)) setSettings(next)
      else {
        // Not allowed: the reminder is off, whatever it was.
        setSettings({ ...next, enabled: false })
        setProblem('denied')
      }
    } catch (e) {
      console.warn('[reminder] not set:', e)
      setProblem('failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={settings.enabled}
        className="profile-page__row"
        disabled={busy}
        onClick={() => void apply({ ...settings, enabled: !settings.enabled })}
      >
        <span className="material-icons-outlined" aria-hidden="true">notifications</span>
        <span className="profile-page__row-label">
          {t('profile.vocabReminder.label')}
          <span className="profile-page__row-sub">{settings.enabled ? clock(settings.hour, settings.minute) : t('profile.vocabReminder.offSubtitle')}</span>
        </span>
        <span className={`profile-page__switch${settings.enabled ? ' active' : ''}`} aria-hidden="true" />
      </button>
      {settings.enabled && (
        <div className="profile-page__row profile-page__row--chips" role="group" aria-label={t('profile.vocabReminder.label')}>
          {TIMES.map(([name, hour, minute]) => {
            const chosen = settings.hour === hour && settings.minute === minute
            return (
              <button key={name} type="button" className={`profile-page__chip${chosen ? ' active' : ''}`} aria-pressed={chosen} disabled={busy} onClick={() => void apply({ ...settings, hour, minute })}>
                {t(`profile.vocabReminder.${name}`)}
              </button>
            )
          })}
        </div>
      )}
      {problem && (
        <p className="profile-modal__error" role="alert">
          {t(problem === 'denied' ? 'profile.vocabReminder.permissionDeniedBody' : 'profilePage.reminderFailed')}
        </p>
      )}
    </>
  )
}
