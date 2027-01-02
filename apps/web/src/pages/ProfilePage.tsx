import { useState } from 'react'
import { capabilitiesFor } from '@textstack/shared'
import { useAuth } from '../context/AuthContext'
import { useDarkMode, type ThemeMode } from '../hooks/useDarkMode'
import { useTranslation } from '../hooks/useTranslation'
import { GuestDeleteDialog } from '../components/auth/GuestDeleteDialog'
import { ProfileEditor } from '../components/auth/ProfileModal'
import { FeedbackDialog } from '../components/FeedbackDialog'
import { HELP_URL } from '../components/Footer'
import { LocalizedLink } from '../components/LocalizedLink'
import { VocabReminderRow } from '../components/profile/VocabReminderRow'
import { AppVersionRow } from '../components/profile/AppVersionRow'
import { SeoHead } from '../components/SeoHead'
import { Drop } from '../components/Drop'

const THEMES: [ThemeMode, string][] = [['system', 'profilePage.themeAuto'], ['light', 'v2Reader.themeLight'], ['dark', 'v2Reader.themeDark']]

/** The pages the profile links to: [path, icon, label]. */
// #1962: Vocabulary (the saved words and their review) lives here, not in the bottom bar.
const LINKS: [string, string, string][] = [
  ['/vocabulary', 'school', 'nav.vocabulary'],
  ['/highlights', 'auto_fix_high', 'nav.highlights'],
  ['/mcp', 'key', 'connect.title'],
]
const INFO: [string, string, string][] = [
  ['/about', 'info', 'footer.about'],
  ['/privacy', 'shield', 'footer.privacy'],
  ['/terms', 'description', 'footer.terms'],
  ['/dmca', 'error_outline', 'footer.dmca'],
  ['/contact', 'mail', 'footer.contact'],
]

/**
 * The Profile tab (#1664): the account on one page, as in the Android app. With no session: the way to sign in.
 * A guest: what a guest session is and the way to an account. Then the profile itself (`ProfileEditor`), the
 * theme, the links, and the way out (sign-out; for a guest, the deletion of the guest data).
 * The assistant row shows for a guest too: its page says that an assistant needs an account.
 */
export function ProfilePage() {
  const { user, isLoading, logout, openAuthModal } = useAuth()
  const { t } = useTranslation()
  const { mode, setMode } = useDarkMode()
  const [showGuestDelete, setShowGuestDelete] = useState(false)
  const [showFeedback, setShowFeedback] = useState(false)
  const [signOutFailed, setSignOutFailed] = useState(false)
  const { isGuest, isAccount } = capabilitiesFor(user)
  // One sign-out at a time: in the Android app it sends the device's changes first, which takes a moment.
  const [signingOut, setSigningOut] = useState(false)
  const signOut = async () => {
    setSignOutFailed(false)
    setSigningOut(true)
    const left = await logout()
    setSigningOut(false)
    setSignOutFailed(!left)
  }

  const rows = (items: [string, string, string][]) => items.map(([to, icon, label]) => (
    <LocalizedLink key={to} to={to} className="profile-page__row">
      <span className="material-icons-outlined" aria-hidden="true">{icon}</span>
      <span className="profile-page__row-label">{t(label)}</span>
      <span className="material-icons-outlined profile-page__chevron" aria-hidden="true">chevron_right</span>
    </LocalizedLink>
  ))
  const settings = (
    <nav className="profile-page__rows" aria-label={t('nav.profile')}>
      {user && rows(LINKS)}
      <div className="profile-page__row">
        <span className="material-icons-outlined" aria-hidden="true">contrast</span>
        <span className="profile-page__row-label" id="profile-theme">{t('v2Reader.theme')}</span>
        <span className="profile-page__chips" role="group" aria-labelledby="profile-theme"><Drop />
          {THEMES.map(([value, label]) => (
            <button key={value} type="button" className={`profile-page__chip${mode === value ? ' active' : ''}`} aria-pressed={mode === value} onClick={(e) => setMode(value, e.currentTarget)}>
              {t(label)}
            </button>
          ))}
        </span>
      </div>
      {/* With no session too: the reminder is the device's, and a reader who signed out can still turn it off. */}
      <VocabReminderRow />
      <a href={HELP_URL} className="profile-page__row" target="_blank" rel="noopener noreferrer">
        <span className="material-icons-outlined" aria-hidden="true">help_outline</span>
        <span className="profile-page__row-label">{t('footer.help')}</span>
        <span className="material-icons-outlined profile-page__chevron" aria-hidden="true">open_in_new</span>
      </a>
      {/* #2101: the only way in on a phone and in the Android app: the header hides the account menu there. */}
      {isAccount && (
        <button type="button" className="profile-page__row" onClick={() => setShowFeedback(true)}>
          <span className="material-icons-outlined" aria-hidden="true">feedback</span>
          <span className="profile-page__row-label">{t('profile.feedback.label')}</span>
          <span className="material-icons-outlined profile-page__chevron" aria-hidden="true">chevron_right</span>
        </button>
      )}
      {rows(INFO)}
      <AppVersionRow />
      {user && (isGuest ? (
        // A guest has no way back in: the way out is the deletion of the guest data, behind a confirm.
        <button type="button" className="profile-page__row profile-page__row--quiet" onClick={() => setShowGuestDelete(true)}>
          <span className="profile-page__row-label">{t('guest.deleteData')}</span>
        </button>
      ) : (
        <>
          <button type="button" className="profile-page__row profile-page__row--danger" disabled={signingOut} aria-busy={signingOut} onClick={() => void signOut()}>
            <span className="material-icons-outlined" aria-hidden="true">logout</span>
            <span className="profile-page__row-label">{t('profilePage.signOut')}</span>
          </button>
          {signOutFailed && <p className="profile-modal__error" role="alert">{t('profilePage.signOutFailed')}</p>}
        </>
      ))}
    </nav>
  )

  return (
    <main className="profile-page">
      <SeoHead title={t('nav.profile')} noindex />
      {!user ? (
        // The session check is still running: nothing yet, so the sign-in block does not flash.
        !isLoading && (
          <>
            <div className="profile-page__card">
              <span className="material-icons-outlined profile-page__face" aria-hidden="true">account_circle</span>
              <h1 className="profile-page__title">{t('nav.profile')}</h1>
              <p>{t('profilePage.signInPrompt')}</p>
              <button type="button" className="profile-modal__btn press-main" onClick={() => openAuthModal('login')}>{t('library.signedOut.signIn')}</button>
            </div>
            {settings}
          </>
        )
      ) : (
        <>
          {isGuest && (
            <div className="profile-page__card">
              <span className="material-icons-outlined profile-page__face" aria-hidden="true">account_circle</span>
              <h1 className="profile-page__title">{t('guest.cardTitle')}</h1>
              <p>{t('guest.cardBody')}</p>
              <button type="button" className="profile-modal__btn press-main" onClick={() => openAuthModal('register')}>{t('guest.createAccount')}</button>
              <button type="button" className="profile-page__link" onClick={() => openAuthModal('login')}>{t('guest.cardSignIn')}</button>
            </div>
          )}
          {/* Keyed by the user: another account, or a guest that became an account, starts the form over. */}
          <ProfileEditor key={`${user.id}:${isGuest}`}>{settings}</ProfileEditor>
        </>
      )}
      {showFeedback && <FeedbackDialog onClose={() => setShowFeedback(false)} />}
      {showGuestDelete && <GuestDeleteDialog onClose={() => setShowGuestDelete(false)} />}
    </main>
  )
}
