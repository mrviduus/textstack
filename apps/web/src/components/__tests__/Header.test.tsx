import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Header } from '../Header'

const authState = { isAuthenticated: false, isLoading: false }

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => authState,
}))
vi.mock('../../context/LanguageContext', () => ({
  useLanguage: () => ({
    language: 'en',
    getLocalizedPath: (p: string) => `/en${p === '/' ? '' : p}`,
    switchLanguage: () => {},
  }),
}))
vi.mock('../../hooks/useScrolled', () => ({ useScrolled: () => false }))
vi.mock('../../hooks/useDarkMode', () => ({ useDarkMode: () => ({ isDark: false, toggleTheme: () => {} }) }))
vi.mock('../../hooks/useTranslation', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'nav.home': 'Home',
        'nav.library': 'Library',
        'nav.vocabulary': 'Vocabulary',
        'nav.about': 'About',
        'nav.aboutTextStack': 'About TextStack',
        'nav.brandTitle': 'TextStack',
      }
      return map[key] ?? key
    },
  }),
}))
vi.mock('../auth/LoginButton', () => ({ LoginButton: () => <button>Sign in</button> }))
vi.mock('../auth/UserMenu', () => ({ UserMenu: () => <div data-testid="user-menu" /> }))
vi.mock('../library/UploadButton', () => ({ UploadButton: () => <button>Upload</button> }))
function renderHeader(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Header />
    </MemoryRouter>
  )
}

describe('Header', () => {
  beforeEach(() => {
    authState.isAuthenticated = false
    authState.isLoading = false
  })

  it('authenticated: shows Library and Highlights (Vocabulary is in the user menu, #1962), hides Home + About', () => {
    authState.isAuthenticated = true
    renderHeader()
    expect(screen.queryByTitle('Home')).not.toBeInTheDocument()
    expect(screen.getByTitle('Library')).toBeInTheDocument()
    expect(screen.queryByTitle('Vocabulary')).not.toBeInTheDocument()
    expect(screen.queryByTitle('About TextStack')).not.toBeInTheDocument()
  })

  it('the link of the page the reader is on says so (aria-current), the other link does not', () => {
    authState.isAuthenticated = true
    renderHeader('/en/library')
    expect(screen.getByTitle('Library')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByTitle('nav.highlights')).not.toHaveAttribute('aria-current')
  })

  it('has no feedback button: the way in is the profile and the account menu (#2101)', () => {
    authState.isAuthenticated = true
    renderHeader()
    expect(screen.queryByRole('button', { name: /feedback/i })).not.toBeInTheDocument()
  })

  it('has no theme button on a page that is always dark', () => {
    render(<MemoryRouter><Header dark /></MemoryRouter>)
    expect(screen.queryByRole('button', { name: /mode/ })).not.toBeInTheDocument()
  })

  it('unauthenticated: hides Library/Vocabulary, keeps About', () => {
    authState.isAuthenticated = false
    renderHeader()
    expect(screen.queryByTitle('Home')).not.toBeInTheDocument()
    expect(screen.queryByTitle('Library')).not.toBeInTheDocument()
    expect(screen.getByTitle('About TextStack')).toBeInTheDocument()
  })

  it.each([true, false])('the logo opens the home page, not the Library (signed in: %s)', (signedIn) => {
    authState.isAuthenticated = signedIn
    renderHeader()
    expect(screen.getByTitle('TextStack')).toHaveAttribute('href', '/en')
  })
})
