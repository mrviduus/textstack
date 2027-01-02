// The entry of the static pages (scripts/prerender-pages.mjs): the real pages, rendered to HTML.
import type { ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { AboutPage } from './pages/AboutPage'
import { HomePage } from './pages/HomePage'
import { PrivacyPage } from './pages/PrivacyPage'
import { TermsPage } from './pages/TermsPage'
import { catalog } from './locales/catalog'

const { home, about, privacy, terms } = catalog as unknown as {
  home: { hero: { seoTitle: string; seoDescription: string } }
} & Record<'about' | 'privacy' | 'terms', { seoTitle: string; seoDesc: string }>

/** By path under /en/. `quiet`: a browser with JavaScript never shows the static text, so the page opens as it always did. */
export const PAGES: Record<string, { Page: ComponentType; title: string; description: string; quiet?: boolean }> = {
  '': { Page: HomePage, title: home.hero.seoTitle, description: home.hero.seoDescription, quiet: true },
  'about/': { Page: AboutPage, title: about.seoTitle, description: about.seoDesc, quiet: true },
  'privacy/': { Page: PrivacyPage, title: privacy.seoTitle, description: privacy.seoDesc },
  'terms/': { Page: TermsPage, title: terms.seoTitle, description: terms.seoDesc },
}

export function render(path: string) {
  const { Page, ...head } = PAGES[path]
  return { ...head, body: renderToStaticMarkup(<MemoryRouter initialEntries={[`/en/${path}`]}><Page /></MemoryRouter>) }
}
