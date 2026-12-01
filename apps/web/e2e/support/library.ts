import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { expect, target } from './test'

/** The book file of the scenarios: three chapters (The Pond, The Woods, The Village). */
export const BOOK = { title: 'E2E V2 sync', firstPage: 'The Pond, paragraph 1.' }
const FILE = {
  name: 'v2-sync.epub',
  mimeType: 'application/epub+zip',
  buffer: readFileSync(fileURLToPath(new URL('../fixtures/v2-sync.epub', import.meta.url))),
}

/** The first screen of a new reader: the home page on the web, the empty library in the Android app. */
export async function expectFirstRun(page: Page) {
  const invitation = target() === 'android'
    ? page.getByRole('heading', { name: 'Your reader is ready' })
    : page.getByRole('button', { name: 'Upload your book' })
  await expect(invitation).toBeVisible()
}

/** The file goes into the page's file field. The test cannot drive the file picker of the system. */
export async function addBook(page: Page) {
  await page.locator('input[type="file"]').first().setInputFiles(FILE)
}

export const bookInLibrary = (page: Page) => page.getByRole('link', { name: BOOK.title, exact: true })

/** Opens the book on the reading screen, from the library, from the page of the book, or after an add. */
export async function openBook(page: Page) {
  const inLibrary = bookInLibrary(page)
  const read = page.getByRole('link', { name: /^(Start|Continue) Reading$/ })
  const bookText = page.getByTitle('Book text')
  await expect(inLibrary.or(read).or(bookText).first()).toBeVisible({ timeout: 30_000 })
  if (await inLibrary.isVisible()) await inLibrary.click()
  await expect(read.or(bookText).first()).toBeVisible({ timeout: 30_000 })
  if (await read.isVisible()) await read.click()
}

/** From the reading screen. On the web the way back can pass the page of the book. */
export async function backToLibrary(page: Page) {
  await page.getByRole('link', { name: 'Back to the library' }).click()
  const fromBookPage = page.getByRole('link', { name: '← Back to Library' })
  await expect(bookInLibrary(page).or(fromBookPage).first()).toBeVisible()
  if (await fromBookPage.isVisible()) await fromBookPage.click()
}
