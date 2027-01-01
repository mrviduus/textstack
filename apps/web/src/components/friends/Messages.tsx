import { useEffect, useId, useState } from 'react'
import { friendsApi, LAST_MESSAGE, unreadMessages, type FriendsState } from '@textstack/shared'
import { useTranslation } from '../../hooks/useTranslation'
import { emitDataChange } from '../../lib/dataEvents'
import { LocalizedLink } from '../LocalizedLink'
import { Sheet } from '../Sheet'
import { Connect } from './Connect'
import { ReaderAvatar } from './ReaderAvatar'

/**
 * The profile's "Messages" part (story 19): what TextStack says to the reader. Nobody can answer here, and readers do
 * not write to each other. Today it is one message, the founder's welcome. It opens by itself on the first visit of the
 * profile; after that it stays in the list. An open message is read, on every device.
 */
export function Messages({ messages }: { messages: NonNullable<FriendsState['messages']> }) {
  const { t } = useTranslation()
  const { founder } = messages
  const unread = unreadMessages({ messages }) > 0
  const [open, setOpen] = useState(unread)
  const titleId = useId()
  const name = founder.name.trim().split(/\s+/)[0]

  useEffect(() => {
    if (!open || !unread) return
    // Offline or a failure: the message stays new, and the next open tries again.
    friendsApi.markMessagesRead(LAST_MESSAGE).then(() => emitDataChange('friends'), () => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each open
  }, [open])

  return (
    <section className="profile-friends" aria-labelledby={titleId}>
      <h2 id={titleId} className="profile-modal__title">{t('messages.title')}</h2>
      <button type="button" className={`message-row${unread ? ' message-row--new' : ''}`} onClick={() => setOpen(true)}>
        <ReaderAvatar name={founder.name} avatarUrl={founder.avatarUrl} />
        <span className="profile-page__row-label">
          {t('messages.welcomeTitle')}
          <span className="profile-page__row-sub">{t('messages.fromFounder', { name })}</span>
        </span>
        {unread && <span className="message-row__new">{t('messages.new')}</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('messages.welcomeTitle')}>
        <div className="message__from">
          <ReaderAvatar name={founder.name} avatarUrl={founder.avatarUrl} />
          <span>{t('messages.fromFounder', { name })}</span>
        </div>
        <p>{t('messages.welcomeText')}</p>
        {founder.hasProfile && <p>{t('messages.welcomeBooks')}</p>}
        <Connect userId={founder.userId} name={name} label={t('messages.addFounder', { name })} />
        <div className="message__links">
          {founder.hasProfile && <LocalizedLink to={`/profiles/${founder.userId}`} className="profile-page__link">{t('messages.founderBooks')}</LocalizedLink>}
          <LocalizedLink to="/contact" className="profile-page__link">{t('messages.write')}</LocalizedLink>
        </div>
      </Sheet>
    </section>
  )
}
