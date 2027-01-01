import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Locator, Page } from '@playwright/test'
import { pressBack } from './device'
import { expect, target } from './test'

/** The book file of the scenarios: three chapters (The Pond, The Woods, The Village). */
export const BOOK = { title: 'E2E V2 sync', firstPage: 'The Pond, paragraph 1.' }
const epub = (name: string) => ({
  name,
  mimeType: 'application/epub+zip',
  buffer: readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url))),
})
export const FILE = epub('v2-sync.epub')
/** A book with a cover picture. */
export const BOOK_WITH_COVER = { title: 'Frankenstein; Or, The Modern Prometheus', file: epub('frankenstein.epub') }
/** A book whose main text is one chapter (The Pond, a few screens), then a long Afterword and an Index: its back matter. */
export const BOOK_WITH_AFTERWORD = { title: 'E2E Afterword', file: epub('afterword.epub') }

/** The first screen of a new reader: the home page on the web, the empty library in the Android app. */
export async function expectFirstRun(page: Page) {
  const invitation = target(page) === 'android'
    ? page.getByRole('heading', { name: 'Your reader is ready' })
    : page.getByRole('link', { name: 'Start reading' }).first()
  await expect(invitation).toBeVisible()
}

/** The file goes into the page's file field. The test cannot drive the file picker of the system. */
export async function addBook(page: Page, file = FILE) {
  const fileField = page.locator('input[type="file"]').first()
  // .first(): a wide library page has two, in the header and the floating "+".
  const uploadButton = page.getByRole('button', { name: 'Upload book' }).first()
  await expect(fileField.or(uploadButton).first()).toBeAttached()
  // A screen with no file field: the "Upload book" button opens the dialog that has one.
  if (await fileField.count()) await fileField.setInputFiles(file)
  else {
    await uploadButton.click()
    // The field of the dialog: a library that still loads has a hidden one of its own, which goes away with the file.
    await page.getByRole('dialog').locator('input[type="file"]').setInputFiles(file)
  }
  // In the app the add ends on the reading screen: the upload dialog opens the book by itself, after a sync pass that can
  // show the book in the library first. A step after the add starts from the reading screen.
  if (target(page) === 'android') await expect(page.getByTitle('Book text')).toBeVisible({ timeout: 60_000 })
}

/** The library shows the book's cover picture, not the cover made of its title. */
export async function expectCover(page: Page, title: string) {
  const cover = page.getByRole('img', { name: title, exact: true }).first()
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0).catch(() => false),
    { message: `the cover of "${title}"`, timeout: 30_000 }).toBe(true)
}

// .first(): a book the reader reads now shows twice, under Continue reading and in the list (#1952).
export const bookInLibrary = (page: Page, title = BOOK.title) => page.getByRole('link', { name: title, exact: true }).first()

/** Opens the book on the reading screen, from the library, from the page of the book, or after an add. */
export async function openBook(page: Page, title = BOOK.title) {
  const inLibrary = bookInLibrary(page, title)
  const read = page.getByRole('link', { name: /^(Start|Continue) Reading$/ })
  const bookText = page.getByTitle('Book text')
  await expect(inLibrary.or(read).or(bookText).first()).toBeVisible({ timeout: 30_000 })
  if (await inLibrary.isVisible()) await inLibrary.click()
  await expect(read.or(bookText).first()).toBeVisible({ timeout: 30_000 })
  if (await read.isVisible()) await read.click()
}

/** The reader leaves the reading screen. On the web the screen behind it can be the home page or the page of the book. */
async function leaveReadingScreen(page: Page) {
  const bookText = page.getByTitle('Book text')
  if (target(page) === 'android') {
    // The Back button of the phone: the bars of the reading screen can be hidden. Back first closes an open panel.
    // Only while the app is on the reading screen: one Back too many leaves the app.
    await expect(async () => {
      if (/\/read(\/|$)/.test(new URL(page.url()).pathname)) pressBack()
      await expect(bookText).toBeHidden({ timeout: 3000 })
    }).toPass({ timeout: 20_000 })
    return
  }
  // The bars of the reading screen hide while the reader reads: Escape shows them.
  await expect(async () => {
    if (!(await bookText.isVisible())) return
    await page.keyboard.press('Escape')
    await page.getByRole('link', { name: 'Back to the library' }).click({ timeout: 2000 })
  }).toPass({ timeout: 20_000 })
  await expect(bookText).toBeHidden()
}

/** From the reading screen to the library. */
export async function backToLibrary(page: Page) {
  await leaveReadingScreen(page)
  await page.getByRole('link', { name: /(^| )Library$/ }).first().click()
}

/** A new book, open on its first page. */
export async function openNewBook(page: Page) {
  await addBook(page)
  await openBook(page)
}

/**
 * #1962: to the vocabulary, the reader's way: in the Android app through the profile; on the web
 * through the account menu of the header (its button is named by the reader's name: found by its class).
 */
async function goToVocabulary(page: Page) {
  if (target(page) === 'android') await page.getByRole('link', { name: /(^| )Profile$/ }).click()
  else await page.locator('button.user-menu__trigger').click()
  await page.getByRole('link', { name: /(^| )Vocabulary$/ }).first().click()
}

/** From the reading screen to the vocabulary. */
export async function openVocabulary(page: Page) {
  await leaveReadingScreen(page)
  await goToVocabulary(page)
}

/** From the reading screen to the Highlights page. In the Android app the way is through the profile. */
export async function openHighlights(page: Page) {
  await leaveReadingScreen(page)
  if (target(page) === 'android') await page.getByRole('link', { name: /(^| )Profile$/ }).click()
  await page.getByRole('link', { name: /Highlights/ }).first().click()
}

/** The library, from any screen that has the main links. */
export async function openLibrary(page: Page) {
  if (/\/library\/?$/.test(new URL(page.url()).pathname)) return
  await page.getByRole('link', { name: /(^| )Library$/ }).first().click()
}

/** Types into the one search field of the library: it filters the reader's own books. */
export async function searchLibrary(page: Page, words: string) {
  await page.getByRole('searchbox', { name: 'Search books' }).fill(words)
}

/** Types into the library's search field, then taps the row that searches Open Library. */
export async function searchOpenLibrary(page: Page, words: string) {
  await searchLibrary(page, words)
  await page.getByRole('button', { name: `Search Open Library for “${words}”` }).click()
}

/** One action of the book's "Options" menu. */
export async function bookOption(page: Page, option: 'Mark as finished' | 'Delete' | 'Who can read' | 'Public profile' | 'Send to Kindle' | 'Share') {
  await page.getByRole('button', { name: 'Options' }).first().click()
  await page.getByRole('menuitem', { name: option, exact: true }).click()
}

/** The vocabulary, from a screen that has the main links (#1962: through the profile or the account menu). */
export async function openVocabularyFromAnyScreen(page: Page) {
  await goToVocabulary(page)
}

/** The library is loaded and has no book: it shows the panel that offers the first book. */
export async function expectEmptyLibrary(page: Page) {
  const offer = target(page) === 'android' ? 'Your reader is ready' : 'Drop your first book here'
  await expect(page.getByRole('region', { name: offer })).toBeVisible()
  await expect(bookInLibrary(page)).toBeHidden()
}

/**
 * The library shows the book after the next sync, or no longer shows it. The reader opens the library again, as
 * a pull does, until it is so: a change of another reader comes in only with a sync.
 */
export async function expectBookAfterSync(page: Page, shown: boolean, title = BOOK.title) {
  await expect(async () => {
    await page.reload()
    await openLibrary(page)
    // The empty library, not only a hidden book: a library that is still loading has no book either.
    if (shown) await expect(bookInLibrary(page, title)).toBeVisible({ timeout: 5000 })
    else await expectEmptyLibrary(page)
  }).toPass({ timeout: 30_000 })
}

/**
 * The "Library" filter with its count: the first button of the filters. The tags, the reader's own words, follow it.
 * In the Android app the filters are a drawer behind "Open filters"; on a wide website they always show.
 */
export const libraryFilter = (page: Page) =>
  page.getByRole('navigation', { name: 'Library' }).getByRole('button').first()

/** The reader opens the filters of the library: they are on the screen after it. */
export async function openLibraryFilters(page: Page) {
  if (target(page) === 'android') await page.getByRole('button', { name: 'Open filters' }).click()
  await expect(libraryFilter(page)).toBeInViewport()
}

/** The reader taps the "Library" filter. In the Android app the drawer then closes. */
export async function chooseWholeLibrary(page: Page) {
  const library = libraryFilter(page)
  await library.click()
  if (target(page) === 'android') await expect(library).not.toBeInViewport()
}

/** The page of the book, from the library. After an add, the web app shows the reading screen: back to the library first. */
export async function openBookPage(page: Page, title = BOOK.title) {
  const bookText = page.getByTitle('Book text')
  await expect(bookInLibrary(page, title).or(bookText).first()).toBeVisible({ timeout: 30_000 })
  if (await bookText.isVisible()) await backToLibrary(page)
  await bookInLibrary(page, title).click()
}

/**
 * #2002: the button of a shelf. In the Android app the shelves are a row of pills above the list; on a wide website
 * they are in the side column, after "Library", with their count.
 */
export const shelfButton = (page: Page, shelf: string) => target(page) === 'android'
  ? page.getByRole('navigation', { name: 'Shelves' }).getByRole('button', { name: shelf, exact: true })
  : page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: new RegExp(`^${shelf} \\d+$`) })

/** The library shows the shelf after the next sync. The reader opens the library again, as a pull does. */
export async function expectShelfAfterSync(page: Page, shelf: string) {
  await expect(async () => {
    await page.reload()
    await openLibrary(page)
    await expect(shelfButton(page, shelf)).toBeVisible({ timeout: 5000 })
  }).toPass({ timeout: 30_000 })
}

/** #2004: the reader opens a folded note of this list by its line, if it is not open yet (a second tap folds it). */
export async function openNote(list: Locator, text: string) {
  const note = list.locator('details').filter({ hasText: text }).first()
  if (!(await note.evaluate((d: HTMLDetailsElement) => d.open))) await note.locator('summary').click()
  return note
}
