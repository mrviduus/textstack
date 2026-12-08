// The entry of the static legal pages (scripts/prerender-legal.mjs): the real pages, rendered to HTML.
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { PrivacyPage } from './pages/PrivacyPage'
import { TermsPage } from './pages/TermsPage'
import { catalog } from './locales/catalog'

export const PAGES = { privacy: PrivacyPage, terms: TermsPage }

export function render(page: keyof typeof PAGES) {
  const Page = PAGES[page]
  const { seoTitle, seoDesc } = catalog[page] as { seoTitle: string; seoDesc: string }
  const body = renderToStaticMarkup(<MemoryRouter initialEntries={[`/en/${page}/`]}><Page /></MemoryRouter>)
  return { title: seoTitle, description: seoDesc, body }
}
