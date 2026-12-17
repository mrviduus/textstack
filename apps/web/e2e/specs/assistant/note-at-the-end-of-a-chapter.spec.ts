import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { backToLibrary, openBookPage, openNewBook } from '../../support/library'
import { expectBookOpen, readToTheEndOfTheChapter } from '../../support/readingScreen'

// #1960: "Write a note" at the end of a chapter, next to Discuss. The note shows on the Notes tab of the book page.
test.describe('Discuss a chapter', () => {
  test('Reader writes a note at the end of a chapter and finds it on the Notes tab', { tag: ['@story-5'] }, async ({ page, step }) => {
    // #1984: on Android the sign-in and the first open take half of the usual time, and reading to the end of a
    // chapter turns many pages.
    test.slow()
    await step('Given a reader with a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const write = page.getByRole('button', { name: 'Write a note on the chapter The Pond' })
    await step('When the reader reads to the end of the first chapter', async () => {
      await readToTheEndOfTheChapter(page, write)
    })
    await step('And the reader writes a note there and saves it', async () => {
      await write.click()
      await page.getByRole('textbox', { name: 'Your note' }).fill('The pond is a mirror.')
      await page.getByRole('button', { name: 'Save' }).click()
    })
    await step('Then the reading screen says that the note is saved', async () => {
      await expect(page.getByText('Your note is saved.')).toBeVisible()
    })
    await step('When the reader opens the Notes tab of the book page', async () => {
      await backToLibrary(page)
      await openBookPage(page)
      await page.getByRole('tab', { name: 'Notes' }).click()
    })
    await step('Then the note shows under its chapter, as the note of the reader', async () => {
      const chapter = page.getByRole('tabpanel').getByRole('region', { name: 'The Pond' })
      await expect(chapter).toContainText('The pond is a mirror.')
      await expect(chapter).toContainText('Your note')
    })
  })
})
