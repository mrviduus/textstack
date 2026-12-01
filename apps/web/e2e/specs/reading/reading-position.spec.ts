import { test, expect, openTextStackAgain } from '../../support/test'
import { addBook, openBook } from '../../support/library'
import { expectBookOpen, pageText, turnPage } from '../../support/readingScreen'

test.describe('Reading position', () => {
  test('Reader turns pages, closes TextStack and continues from the same reading position', { tag: ['@story-1'] }, async ({ page, step }) => {
    await step('Given a reader with a book open on the reading screen', async () => {
      await addBook(page)
      await openBook(page)
      await expectBookOpen(page)
    })
    const position = await step('When the reader turns two pages', async () => {
      await turnPage(page)
      await turnPage(page)
      return pageText(page)
    })
    await step('And the reader closes TextStack and opens the book again', async () => {
      page = await openTextStackAgain(page)
      await openBook(page)
    })
    await step('Then the reading screen shows the same reading position', async () => {
      await expect.poll(() => pageText(page)).toBe(position)
    })
  })
})
