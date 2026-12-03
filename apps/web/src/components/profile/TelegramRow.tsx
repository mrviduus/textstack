import { useEffect, useState } from 'react'
import { telegramApi, type TelegramStatus } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'

const POLL_MS = 3000
/** The code of a bot link works 10 minutes (the API's `CodeLifetime`). Then the row offers a new link. */
const LINK_MS = 10 * 60_000

/**
 * The Profile tab's Telegram row (#1754), for an account. "Connect Telegram" gets a bot link with a one-time code;
 * the reader opens it and presses Start in the bot. The row asks the API every 3 seconds until the account has the
 * chat. Hidden when the server has no bot.
 */
export function TelegramRow() {
  const { t } = useTranslation()
  const [status, setStatus] = useState<TelegramStatus | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    telegramApi.getStatus().then(setStatus, () => {})
  }, [])

  // While the link is open, the Start in the bot can come at any moment.
  useEffect(() => {
    if (!link) return
    const timer = setInterval(() => {
      telegramApi.getStatus().then((s) => { if (s.linked) { setStatus(s); setLink(null) } }, () => {})
    }, POLL_MS)
    const expiry = setTimeout(() => setLink(null), LINK_MS)
    return () => { clearInterval(timer); clearTimeout(expiry) }
  }, [link])

  if (!status?.available) return null

  const act = async (action: () => Promise<void>) => {
    setBusy(true)
    setFailed(false)
    try { await action() } catch { setFailed(true) } finally { setBusy(false) }
  }
  const connect = () => act(async () => setLink(await telegramApi.createLink()))
  const disconnect = () => act(async () => {
    await telegramApi.unlink()
    setStatus({ ...status, linked: false })
  })

  return (
    <>
      <div className="profile-page__row">
        <span className="material-icons-outlined" aria-hidden="true">send</span>
        <span className="profile-page__row-label">
          {status.linked ? t('profile.telegram.connected') : t('profile.telegram.label')}
          <span className="profile-page__row-sub">{link ? t('profile.telegram.pressStart') : t('profile.telegram.why')}</span>
        </span>
        {status.linked ? (
          <button type="button" className="profile-page__chip" disabled={busy} aria-label={t('profile.telegram.disconnect')} onClick={() => void disconnect()}>
            {t('profile.telegram.disconnectShort')}
          </button>
        ) : link ? (
          <a className="profile-page__chip" href={link} target="_blank" rel="noopener noreferrer">{t('profile.telegram.open')}</a>
        ) : (
          <button type="button" className="profile-page__chip" disabled={busy} onClick={() => void connect()}>{t('profile.telegram.connect')}</button>
        )}
      </div>
      {failed && <p className="profile-modal__error" role="alert">{t('profile.telegram.failed')}</p>}
    </>
  )
}
