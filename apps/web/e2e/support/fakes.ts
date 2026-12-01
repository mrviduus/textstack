import type { Page, Route } from '@playwright/test'

/** The services outside TextStack that a scenario does not call. The answer is made here. */

// The app calls the API from another origin, so the answer carries the CORS headers that the browser asks for.
const answer = (route: Route, json: unknown) => route.fulfill({
  headers: {
    'access-control-allow-origin': route.request().headers().origin ?? '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*',
  },
  json: route.request().method() === 'OPTIONS' ? {} : json,
})

export const TRANSLATION = 'переклад'

/** The translation service (an LLM) answers every word with one translation. */
export async function fakeTranslation(page: Page) {
  await page.context().route('**/translate', (route) => answer(route, { translatedText: TRANSLATION, sourceLang: 'en', targetLang: 'uk' }))
}

/** The reader has one assistant connected (Claude). The chat itself never loads. */
export async function fakeAssistant(page: Page) {
  await page.context().route('**/me/oauth/grants', (route) => answer(route, {
    items: [{ id: 'g1', clientId: 'c1', clientName: 'Claude', scopes: [], createdAt: '2026-11-15T00:00:00Z', lastUsedAt: null }],
  }))
  await page.context().route('https://claude.ai/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>chat</title>' }))
}
