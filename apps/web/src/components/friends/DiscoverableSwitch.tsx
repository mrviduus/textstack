import { useState } from 'react'
import { friendsApi } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { SwitchRow } from '../profile/SwitchRow'

/**
 * The switch "Show me on book cards" (off by default). A tap saves it at once, with no Save. The profile shows it,
 * and so does an empty "Who reads this book" on a book card.
 */
export function DiscoverableSwitch({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const toggle = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await friendsApi.setDiscoverable(!value)
      onChange(!value)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <SwitchRow
        icon="visibility"
        label={t('profile.friends.discoverable')}
        sub={t('profile.friends.discoverableWhy')}
        ariaLabel={t('profile.friends.discoverable')}
        checked={value}
        busy={busy}
        onToggle={() => void toggle()}
      />
      {failed && <p className="profile-modal__error" role="alert">{t('profile.friends.failed')}</p>}
    </>
  )
}
