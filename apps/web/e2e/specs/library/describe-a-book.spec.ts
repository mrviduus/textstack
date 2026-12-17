import { test, expect, openTextStackAgain } from '../../support/test'
import { signedInReader } from '../../support/account'
import { addBook, openBookPage, openLibrary } from '../../support/library'

// #1917: the reader writes the description of a book on its page; it stays after TextStack opens again.
test.describe('Book page', () => {
  test('Reader writes the description of a book on its page and sees it after opening TextStack again', { tag: ['@story-1'] }, async ({ page, step }) => {
    const words = 'A year by a pond, told by the man who lived there.'
    await step('Given a reader with an account and a book in the library', async () => {
      await signedInReader(page)
      await addBook(page)
    })
    await step('When the reader opens the About tab of the book page and writes its description', async () => {
      await openBookPage(page)
      await page.getByRole('tab', { name: 'About' }).click()
      await page.getByRole('button', { name: /^(Add a|Edit the) description$/ }).click()
      await page.getByRole('textbox', { name: 'Description' }).fill(words)
      await page.getByRole('button', { name: 'Save', exact: true }).click()
    })
    await step('Then the page of the book shows the description', async () => {
      await expect(page.getByText(words)).toBeVisible()
      await expect(page.getByRole('button', { name: 'Edit the description' })).toBeVisible()
    })
    const again = await step('When the reader opens TextStack again and opens the About tab of the book page', async () => {
      const opened = await openTextStackAgain(page)
      await openLibrary(opened)
      await openBookPage(opened)
      await opened.getByRole('tab', { name: 'About' }).click()
      return opened
    })
    await step('Then the page of the book still shows the description', async () => {
      await expect(again.getByText(words)).toBeVisible()
    })
  })
})
