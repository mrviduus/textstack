import { useState } from 'react'
import { friendsApi } from '@textstack/shared'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useTranslation } from '../../hooks/useTranslation'
import { siteUrl } from '../../lib/siteUrl'

/**
 * "Invite a friend" (ADR-036): the reader's personal link, for somebody they know. The link is made on the tap, not
 * before. The code is after the "#", so no server log on the way of the page keeps it.
 */
export function InviteFriend() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { getLocalizedPath } = useLanguage()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<'invite.copied' | 'invite.offDone' | null>(null)
  const [failed, setFailed] = useState(false)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setSaid(null)
    setFailed(false)
    try {
      await work()
    } catch (e) {
      // The reader closed the system's share sheet: nothing to say.
      if (!(e instanceof DOMException && e.name === 'AbortError')) setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const invite = () => run(async () => setUrl(`${siteUrl(getLocalizedPath('/invite'))}#${await friendsApi.getInviteCode()}`))
  const copy = (link: string) => run(async () => { await navigator.clipboard.writeText(link); setSaid('invite.copied') })
  const turnOff = () => run(async () => { await friendsApi.turnOffInvite(); setUrl(null); setSaid('invite.offDone') })

  const text = t('invite.message', { name: user?.name || t('profile.friends.someone') })
  return (
    <div className="invite-friend">
      {url === null ? (
        <button type="button" className="catalog-readers__button" disabled={busy} onClick={() => void invite()}>{t('invite.button')}</button>
      ) : (
        <>
          <p className="who-can-read__note">{t('invite.why')}</p>
          <div className="invite-friend__actions">
            <button type="button" className="catalog-readers__button" disabled={busy} onClick={() => void copy(url)}>{t('invite.copy')}</button>
            <a className="catalog-readers__button" target="_blank" rel="noopener noreferrer" href={`https://t.me/share/url?${new URLSearchParams({ url, text })}`}>{t('invite.telegram')}</a>
            {/* Not in every browser, and not in the WebView of the Android app: Copy link is there for them. */}
            {typeof navigator.share === 'function' && (
              <button type="button" className="catalog-readers__button" disabled={busy} onClick={() => void run(() => navigator.share({ text, url }))}>{t('invite.share')}</button>
            )}
          </div>
          <button type="button" className="who-can-read__find" disabled={busy} onClick={() => void turnOff()}>{t('invite.off')}</button>
        </>
      )}
      <p className="who-can-read__note" role="status">{said ? t(said) : ''}</p>
      {failed && <p className="profile-modal__error" role="alert">{t('invite.failed')}</p>}
    </div>
  )
}
