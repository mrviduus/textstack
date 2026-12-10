import type { Locator, Page, Route } from '@playwright/test'
import { expect, target } from './test'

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
    items: [{ id: 'g1', clientName: 'Claude', redirectHost: 'claude.ai', createdAt: '2026-11-15T00:00:00Z', lastUsedAt: null }],
  }))
  await page.context().route('https://claude.ai/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>chat</title>' }))
}

/**
 * The reader opens the chat. On the web the chat is a new browser tab. Its address names the assistant, the book and
 * the chapter. It also asks the assistant to read the shared chapter, by its share id (#1749). The Android app gives the address to the browser of the phone, which the test does not drive (and the
 * address would go to the real service): there the check stops at the control that opens the chat.
 */
export async function expectTheChatOpens(page: Page, about: { book: string; chapter: string }) {
  const open = page.getByRole('button', { name: /Open the chat/ }).or(page.getByRole('link', { name: /Open the chat/ })).first()
  await expect(open).toBeVisible()
  if (target(page) === 'android') return
  const tab = page.waitForEvent('popup')
  await open.click()
  const chat = new URL((await tab).url())
  expect(chat.origin + chat.pathname).toBe('https://claude.ai/new')
  expect(chat.searchParams.get('q')).toContain(`"${about.book}"`)
  expect(chat.searchParams.get('q')).toContain(`"${about.chapter}"`)
  expect(chat.searchParams.get('q')).toContain('Read the chapter I shared first')
  expect(chat.searchParams.get('q')).toMatch(/share [0-9a-f-]{36}\)/i)
}

/**
 * The reader opens the chat from the reader's bar (#1885): its address names the assistant, the book and the chapter,
 * and asks the assistant to read no shared chapter (none was shared). On Android the check stops at the control, as in
 * {@link expectTheChatOpens}.
 */
export async function expectTheChatOpensOnTheBook(page: Page, open: Locator, about: { book: string; chapter: string }) {
  await expect(open).toBeVisible()
  if (target(page) === 'android') return
  const tab = page.waitForEvent('popup')
  await open.click()
  const chat = new URL((await tab).url())
  expect(chat.origin + chat.pathname).toBe('https://claude.ai/new')
  const q = chat.searchParams.get('q') ?? ''
  expect(q).toContain(`"${about.book}"`)
  expect(q).toContain(`"${about.chapter}"`)
  expect(q).toMatch(/\(TextStack: book [0-9a-f-]{36}, chapter toc-\d+\)/)
  expect(q).not.toMatch(/share [0-9a-f-]{36}\)/i)
}

/** ChatGPT answers with an empty page: a chat that opens goes to no real service. */
export async function fakeChatGpt(page: Page) {
  await page.context().route('https://chatgpt.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>chat</title>' }))
}

/**
 * "Write it with Claude" (or ChatGPT) of the feedback sheet opens a chat. The address has the draft. A connected
 * assistant is asked to send the report; one with no connector, to give the text back. On Android the check stops at the control, as in {@link expectTheChatOpens}.
 */
export async function expectFeedbackChatOpens(page: Page, draft: string, assistant: 'Claude' | 'ChatGPT') {
  const write = page.getByRole('button', { name: `Write it with ${assistant}` })
  await expect(write).toBeVisible()
  if (target(page) === 'android') return
  const tab = page.waitForEvent('popup')
  await write.click()
  const chat = new URL((await tab).url())
  expect(chat.origin + chat.pathname).toBe(assistant === 'Claude' ? 'https://claude.ai/new' : 'https://chatgpt.com/')
  expect(chat.searchParams.get('q')).toContain(`"${draft}"`)
  // Claude is connected in the scenario and sends the report; ChatGPT is not, so it gives the text back.
  expect(chat.searchParams.get('q')).toContain(assistant === 'Claude' ? 'send it to TextStack as feedback' : 'paste it into the TextStack app')
  await expect(page.getByRole('status')).toContainText(`Opened in ${assistant}`)
}

/** The one book that the fake Open Library knows. No cover: the scenario loads no picture from outside. */
export const FOUND_BOOK = { workKey: 'OL893415W', title: 'Dune', author: 'Frank Herbert', coverId: null, firstPublishYear: 1965 }

/** The book file of the scenarios, as Open Library knows it. The file names no author (fixtures/v2-sync.epub). */
export const FOUND_E2E_BOOK = { workKey: 'OL0000001W', title: 'E2E V2 sync', author: null, coverId: null, firstPublishYear: null }

/** The book file of the scenarios under a title that is a little different: other case and a subtitle (#1875). */
export const FOUND_E2E_VOLUME = { workKey: 'OL0000002W', title: 'E2E V2 SYNC: The Pond Volume', author: null, coverId: null, firstPublishYear: null }

/**
 * Open Library answers every search with one book. The API asks Open Library, so the fake answers in place of the
 * API's catalog search, suggestion and work routes. The wishlist and the readers of a book are the real API.
 */
export async function fakeOpenLibrary(page: Page, book: typeof FOUND_BOOK | typeof FOUND_E2E_BOOK | typeof FOUND_E2E_VOLUME = FOUND_BOOK) {
  await page.context().route('**/me/v2/catalog/search?**', (route) => answer(route, { items: [book] }))
  // The Open Library group of the suggestions while the reader types (#1876).
  await page.context().route('**/me/v2/catalog/suggest/catalog?**', (route) => answer(route, { items: [book] }))
  await page.context().route(`**/me/v2/catalog/works/${book.workKey}`, (route) =>
    answer(route, { ...book, description: 'A book of the scenarios.' }))
}
