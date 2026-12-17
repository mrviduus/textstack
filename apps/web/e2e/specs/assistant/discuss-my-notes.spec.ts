import { test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeAssistant } from '../../support/fakes'
import { BOOK, addBook, openBookPage } from '../../support/library'

// #1961: from the book page the reader discusses their own notes on the book with the assistant: the chat asks the
// assistant to read the reader's records with the TextStack tools; no book text goes out.
test.describe('Discuss a chapter', () => {
  test('Reader asks the assistant to discuss their notes on a book from the book page', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a connected assistant and a book', async () => {
      await fakeAssistant(page)
      await signedInReader(page)
      await addBook(page)
    })
    const discuss = page.getByRole('menuitem', { name: 'Discuss my notes on this book' })
    await step('When the reader opens the Assistant menu on the page of the book', async () => {
      await openBookPage(page)
      await page.getByRole('button', { name: /Assistant/ }).click()
    })
    await step('Then the menu offers to discuss the notes of the reader on this book', async () => {
      await expect(discuss).toBeVisible()
    })
    // The Android app gives the chat's address to the phone's browser, which the test does not drive.
    if (target(page) === 'android') return
    await step('When the reader chooses it, then the chat opens and asks the assistant to read the notes of the reader on this book', async () => {
      const tab = page.waitForEvent('popup')
      await discuss.click()
      const q = new URL((await tab).url()).searchParams.get('q') ?? ''
      expect(q).toContain(`my notes on "${BOOK.title}"`)
      expect(q).toContain('get_my_insights, list_checkpoints, list_my_book_highlights')
      expect(q).toMatch(/\(TextStack: book [0-9a-f-]{36}\)$/)
    })
  })
})
