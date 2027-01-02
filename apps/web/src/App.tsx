import { Suspense, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useParams, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LanguageProvider, isValidLanguage } from './context/LanguageContext'
import { GuestLimitsProvider } from './context/GuestLimitsContext'
import { NativeLanguageProvider } from './context/NativeLanguageContext'
// Static pages: eager.
import { HomePage } from './pages/HomePage'
import { AboutPage } from './pages/AboutPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { TermsPage } from './pages/TermsPage'
import { DmcaPage } from './pages/DmcaPage'
import { DeleteAccountPage } from './pages/DeleteAccountPage'
import { ContactPage } from './pages/ContactPage'
import { McpLandingPage } from './pages/McpLandingPage'
import { OAuthConsentPage } from './pages/OAuthConsentPage'
import { ResetPasswordPage } from './pages/ResetPasswordPage'
import { DeviceVerifyPage } from './pages/DeviceVerifyPage'
import { ChangelogPage } from './pages/ChangelogPage'
import { NotFoundPage } from './pages/NotFoundPage'
// User-only / heavy routes — lazy so they ship in separate chunks.
const ReaderPage = lazyPage(() => import('./pages/ReaderPage').then(m => m.ReaderPage))
const LibraryPage = lazyPage(() => import('./pages/LibraryPage').then(m => m.LibraryPage))
const UserBookDetailPage = lazyPage(() => import('./pages/UserBookDetailPage').then(m => m.UserBookDetailPage))
const InvitePage = lazyPage(() => import('./pages/InvitePage').then(m => m.InvitePage))
const SharedBookPage = lazyPage(() => import('./pages/SharedBookPage').then(m => m.SharedBookPage))
const PublicProfilePage = lazyPage(() => import('./pages/PublicProfilePage').then(m => m.PublicProfilePage))
const ProfilePage = lazyPage(() => import('./pages/ProfilePage').then(m => m.ProfilePage))
const VocabularyPage = lazyPage(() => import('./pages/VocabularyPage').then(m => m.VocabularyPage))
const VocabularyReviewPage = lazyPage(() => import('./pages/VocabularyReviewPage').then(m => m.VocabularyReviewPage))
const CatalogSearchPage = lazyPage(() => import('./pages/CatalogSearchPage').then(m => m.CatalogSearchPage))
const CatalogWorkPage = lazyPage(() => import('./pages/CatalogWorkPage').then(m => m.CatalogWorkPage))
const CatalogTitlePage = lazyPage(() => import('./pages/CatalogTitlePage').then(m => m.CatalogTitlePage))
const HighlightsPage = lazyPage(() => import('./pages/HighlightsPage').then(m => m.HighlightsPage))
import { Layout } from './components/Layout'
import { AuthModal } from './components/auth/AuthModal'
import { platform } from './platform'
import { lazyPage, preloadPages } from './lib/lazyPage'
import { CookieBanner } from './components/CookieBanner'
import { AndroidAppBanner } from './components/AndroidAppBanner'
import { Toast } from './components/Toast'
import { CommandPaletteProvider } from './components/CommandPaletteProvider'
import { useTranslation } from './hooks/useTranslation'
import { AppStarted } from './components/AppStarted'
import './styles/theme.css'
import './styles/reader.css'
import './styles/library-search.css'
import './styles/books.css'
import './styles/catalog.css'
import './styles/vocabulary.css'
import './styles/highlights.css'
import './styles/chapter-review.css'
import './styles/auth.css'
import './styles/profile.css'
import './styles/friends.css'
import './styles/dropzone.css'
import './styles/app-shell.css'
import './styles/sheet.css'
import './styles/controls.css'
import './loading/scene.css'

function AuthSuccessToast() {
  const { authSuccessToast, dismissAuthSuccessToast } = useAuth()
  const { t } = useTranslation()
  if (!authSuccessToast) return null
  const message = authSuccessToast === 'merged' ? t('guest.merged') : t('auth.progressSavedToast')
  return <Toast message={message} duration={4000} onClose={dismissAuthSuccessToast} />
}

/**
 * The other half of the sentence above.
 *
 * The server has reported a skipped guest merge since guest sessions shipped, and no client read it
 * — so a reader whose highlights and progress did NOT come across was shown "your progress was
 * kept" all the same. The two are mutually exclusive in AuthContext; this one is deliberately the
 * slower read, because it is the one that asks the reader to notice something.
 */
function GuestMergeSkippedToast() {
  const { guestMergeSkipped, dismissGuestMergeSkipped } = useAuth()
  const { t } = useTranslation()
  if (!guestMergeSkipped) return null
  return (
    <Toast
      message={t('guest.progressNotCarried')}
      duration={9000}
      onClose={dismissGuestMergeSkipped}
    />
  )
}

/** The reader screen. AppStarted beside it: the app started when the screen commits (#1762); Layout does the same. */
const readerScreen = <><ReaderPage /><AppStarted /></>

/** The start of the app comes first: the books, the covers. */
const PRELOAD_AFTER_MS = 2000

function LanguageRoutes() {
  const { lang } = useParams<{ lang: string }>()
  const { isAuthenticated } = useAuth()
  // Only for a reader with a library: a visitor of the landing page needs none of these screens.
  useEffect(() => {
    if (!isAuthenticated) return
    const timer = setTimeout(preloadPages, PRELOAD_AFTER_MS)
    return () => clearTimeout(timer)
  }, [isAuthenticated])

  // Validate language parameter
  if (!isValidLanguage(lang)) {
    return <Navigate to="/en" replace />
  }

  return (
    <LanguageProvider>
      <AuthSuccessToast />
      <GuestMergeSkippedToast />
      <CommandPaletteProvider />
      <Suspense fallback={null}>
        <Routes>
          {/* The reader has its own bars: no header, footer or tab bar. The chapter slug (old links) is
              ignored: the book opens at its synced place. /read-v2: an alias. */}
          <Route path="/library/my/:id/read" element={readerScreen} />
          <Route path="/library/my/:id/read/:chapterSlug" element={readerScreen} />
          <Route path="/library/my/:id/read-v2" element={readerScreen} />
          <Route element={<Layout />}>
            {/* The Android app has no landing page: it opens on the library. */}
            <Route index element={platform.appShell ? <Navigate to="library" replace /> : <HomePage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="privacy" element={<PrivacyPage />} />
            <Route path="terms" element={<TermsPage />} />
            <Route path="dmca" element={<DmcaPage />} />
            <Route path="delete-account" element={<DeleteAccountPage />} />
            <Route path="contact" element={<ContactPage />} />
            <Route path="mcp" element={<McpLandingPage />} />
            {/* OAuth consent (ADR-017): /oauth/authorize 302s here. Not in /ssg/routes, noindex. */}
            <Route path="oauth/consent" element={<OAuthConsentPage />} />
            <Route path="library" element={<LibraryPage />} />
            <Route path="catalog" element={<CatalogSearchPage />} />
            <Route path="catalog/works/:workKey" element={<CatalogWorkPage />} />
            <Route path="catalog/books" element={<CatalogTitlePage />} />
            <Route path="vocabulary" element={<VocabularyPage />} />
            <Route path="vocabulary/review" element={<VocabularyReviewPage />} />
            <Route path="highlights" element={<HighlightsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="invite" element={<InvitePage />} />
            <Route path="shared" element={<SharedBookPage />} />
            <Route path="profiles/:userId" element={<PublicProfilePage />} />
            <Route path="library/my/:id" element={<UserBookDetailPage />} />
            <Route path="reset-password" element={<ResetPasswordPage />} />
            <Route path="changelog" element={<ChangelogPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </LanguageProvider>
  )
}

// Redirect non-language-prefixed URLs to language-prefixed versions
function LegacyRedirect() {
  const location = useLocation()
  return <Navigate to={`/en${location.pathname}${location.search}`} replace />
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/en" replace />} />
      {/* Device Authorization Grant consent (AI-050a) — MCP CLI points here at a
          fixed, language-less URL (/device?code=XXXX-XXXX), so mount top-level. */}
      <Route path="/device" element={<DeviceVerifyPage />} />
      {/* "Send to TextStack" browser extension authorization (Phase 2) — reuses
          the same device flow as /device, only the copy differs. The extension
          hardcodes this stable, language-less URL (/connect-extension?code=…). */}
      <Route path="/connect-extension" element={<DeviceVerifyPage audience="extension" />} />
      {/* Redirect legacy URLs without language prefix */}
      <Route path="/about" element={<LegacyRedirect />} />
      <Route path="/privacy" element={<LegacyRedirect />} />
      <Route path="/terms" element={<LegacyRedirect />} />
      <Route path="/dmca" element={<LegacyRedirect />} />
      <Route path="/delete-account" element={<LegacyRedirect />} />
      <Route path="/contact" element={<LegacyRedirect />} />
      <Route path="/changelog" element={<LegacyRedirect />} />
      <Route path="/library" element={<LegacyRedirect />} />
      <Route path="/vocabulary" element={<LegacyRedirect />} />
      <Route path="/vocabulary/review" element={<LegacyRedirect />} />
      <Route path="/highlights" element={<LegacyRedirect />} />
      <Route path="/profile" element={<LegacyRedirect />} />
      <Route path="/:lang/*" element={<LanguageRoutes />} />
    </Routes>
  )
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <GuestLimitsProvider>
          <NativeLanguageProvider>
            <AppRoutes />
          </NativeLanguageProvider>
        </GuestLimitsProvider>
        <AuthModal />
        {/* The website's own parts: not in the Android app. */}
        {platform.siteChrome && <CookieBanner />}
        {platform.siteChrome && <AndroidAppBanner />}
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
