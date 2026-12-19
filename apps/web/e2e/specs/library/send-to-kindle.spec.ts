import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { addBook, backToLibrary, bookInLibrary, bookOption, openBook } from '../../support/library'

// #2018: the stack has no e-mail key, so the server skips the e-mail and answers as if it was sent.
test.describe('Library', () => {
  test('Reader sends a book to their Kindle, and the next time the app knows the address', { tag: ['@story-1'] }, async ({ page, step }) => {
    const sheet = page.getByRole('dialog', { name: 'Send to Kindle' })
    const address = sheet.getByLabel('Your Kindle address')
    await step('Given a reader with an account and an EPUB book in the library', async () => {
      await signedInReader(page)
      await addBook(page)
      await openBook(page)
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
    })
    await step('When the reader chooses Send to Kindle, types the Kindle address and sends', async () => {
      await bookOption(page, 'Send to Kindle')
      await address.fill('e2e.reader@kindle.com')
      await sheet.getByRole('button', { name: 'Send' }).click()
    })
    await step('Then the app says the book is sent to the Kindle', async () => {
      await expect(page.getByRole('status').filter({ hasText: 'Sent to your Kindle' })).toBeVisible()
      await expect(sheet).toBeHidden()
    })
    await step('When the reader chooses Send to Kindle again', async () => {
      await bookOption(page, 'Send to Kindle')
    })
    await step('Then the Kindle address is already there', async () => {
      await expect(address).toHaveValue('e2e.reader@kindle.com')
    })
  })
})
