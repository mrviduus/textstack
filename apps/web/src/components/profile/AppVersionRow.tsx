import { useEffect, useState } from 'react'
import { platform } from '../../platform'
import { useTranslation } from '../../hooks/useTranslation'

/**
 * "1.2.0 (187) · bundle 1a2b3c4 · 3 Dec 2026, 14:05": the live update bundle that runs ("built in": the APK's own),
 * and when it was built, in the reader's own time zone.
 */
export function versionLine(info: { version: string; build: string; builtAt: string; bundle: string | null }): string {
  const at = new Date(info.builtAt)
  const when = Number.isNaN(at.getTime())
    ? ''
    : ` · ${at.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
  const bundle = info.bundle ? `bundle ${info.bundle.slice(0, 7)}` : 'built in'
  return `${info.version} (${info.build}) · ${bundle}${when}`
}

/** The Profile tab's version row (#1756): which build the Android app is, and when it was built. Absent on the website. */
export function AppVersionRow() {
  const { t } = useTranslation()
  const [line, setLine] = useState<string | null>(null)

  useEffect(() => {
    platform.appBuild?.().then((info) => setLine(versionLine(info)), () => {})
  }, [])

  if (!line) return null
  return (
    <div className="profile-page__row">
      <span className="material-icons-outlined" aria-hidden="true">info</span>
      <span className="profile-page__row-label">{t('profile.version')}</span>
      <span className="profile-page__row-value">{line}</span>
    </div>
  )
}
