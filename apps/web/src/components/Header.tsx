import { NavLink } from 'react-router-dom'
import { BrandMark } from './BrandMark'
import { ThemeIcon } from './ThemeIcon'
import { LocalizedLink } from './LocalizedLink'
import { useLanguage } from '../context/LanguageContext'
import { LoginButton } from './auth/LoginButton'
import { UserMenu } from './auth/UserMenu'
import { useAuth } from '../context/AuthContext'
import { useScrolled } from '../hooks/useScrolled'
import { useDarkMode } from '../hooks/useDarkMode'
import { useTranslation } from '../hooks/useTranslation'
import { UploadButton } from './library/UploadButton'
import { emit } from '../lib/telemetry/navTelemetry'
import { Drop } from './Drop'

/** `dark`: the header of a page that is dark in both themes. The theme button would change nothing there. */
export function Header({ dark = false }: { dark?: boolean }) {
  const { isAuthenticated, isLoading } = useAuth()
  const isScrolled = useScrolled(50)
  const { isDark, toggleTheme } = useDarkMode()
  const { t } = useTranslation()
  const { getLocalizedPath } = useLanguage()

  return (
    <header className={`site-header ${isScrolled ? 'site-header--scrolled' : ''} ${dark ? 'theme-dark' : ''}`}>
      <div className="site-header__left">
        <LocalizedLink
          to="/"
          className="site-header__brand"
          title={t('nav.brandTitle')}
          onClick={() => emit('header.click', { item: 'logo', auth: isAuthenticated })}
        >
          <BrandMark />
          <span className="site-header__wordmark">TextStack</span>
        </LocalizedLink>
        <nav className="site-header__nav-links"><Drop line={7} />
          {isAuthenticated && (
            <NavLink
              to={getLocalizedPath('/library')}
              className="site-header__nav-link"
              title={t('nav.library')}
              onClick={() => emit('header.click', { item: 'library' })}
            >
              {t('nav.library')}
            </NavLink>
          )}
          {isAuthenticated && (
            <NavLink
              to={getLocalizedPath('/highlights')}
              className="site-header__nav-link"
              title={t('nav.highlights')}
              onClick={() => emit('header.click', { item: 'highlights' })}
            >
              {t('nav.highlights')}
            </NavLink>
          )}
          {!isAuthenticated && (
            <LocalizedLink
              to="/about"
              className="site-header__nav-link site-header__nav-link--secondary"
              title={t('nav.aboutTextStack')}
            >
              {t('nav.about')}
            </LocalizedLink>
          )}
        </nav>
      </div>
      <div className="site-header__right">
        <UploadButton />
        {!dark && (
          <button
            className="site-header__icon-btn site-header__theme-btn"
            onClick={(e) => toggleTheme(e.currentTarget)}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <ThemeIcon sun={isDark} />
          </button>
        )}
        {!isLoading && (isAuthenticated ? <UserMenu /> : <LoginButton />)}
      </div>
    </header>
  )
}
