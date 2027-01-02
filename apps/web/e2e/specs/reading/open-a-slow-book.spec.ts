import { test, expect } from '../../support/test'
import { backToLibrary, BOOK, openBook, openNewBook } from '../../support/library'
import { expectBookOpen, expectNoLoadingScene, holdTheBookFile } from '../../support/readingScreen'

// A slow book shows the loading scene. On Android the file is on the device, so a test cannot make it slow: web only.
test.describe('Opening a book', () => {
  test('Reader sees which book opens, sees the error when the connection breaks, and tries again', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    const opening = page.getByRole('status').filter({ hasText: `Opening ${BOOK.title}…` })
    await step('Given a reader with a book in the library', async () => {
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
    })
    let file = await step('When the reader opens the book on a slow connection', async () => {
      const held = await holdTheBookFile(page)
      await openBook(page)
      return held
    })
    await step('Then the screen says which book opens, and the reader can go back', async () => {
      await expect(opening).toBeVisible()
      // `trial`: nothing covers the link, and the reader stays.
      await page.getByRole('link', { name: 'Back to the library' }).click({ trial: true })
    })
    await step('When the connection breaks', async () => {
      file.lost()
    })
    await step('Then the screen shows the error in its place', async () => {
      await expect(page.getByRole('alert')).toBeVisible()
      await expectNoLoadingScene(page)
    })
    await step('When the reader tries again', async () => {
      file = await holdTheBookFile(page)
      await page.getByRole('button', { name: 'Retry' }).click()
      await expect(opening).toBeVisible()
    })
    await step('And the file of the book arrives', async () => {
      file.arrives()
    })
    await step('Then the reader reads the book', async () => {
      await expectBookOpen(page)
    })
  })
})
