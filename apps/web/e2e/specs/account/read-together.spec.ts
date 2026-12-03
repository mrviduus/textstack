import { test, expect } from '../../support/test'
import { expectBookInAccount, signedInReader } from '../../support/account'
import { fakeOpenLibrary, FOUND_E2E_BOOK } from '../../support/fakes'
import { backToLibrary, BOOK, openLibrary, openNewBook } from '../../support/library'
import { openProfile } from '../../support/telegram'

test.describe('Account', () => {
  test('Reader finds another reader of the same book, and they become friends', { tag: ['@story-11'] }, async ({ page, secondDevice, step }) => {
    // Two readers, and a wait for the sync pass that sends the book of the first reader.
    test.slow()
    const anyaPage = secondDevice
    const showMe = () => page.getByLabel('Show me on book cards')
    // Every account that shows itself on the card of this book is in the list, the readers of earlier runs too.
    const run = Math.random().toString(36).slice(2, 7)

    const vasyl = await step('Given Vasyl with an account has the book in the library', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      // The book opens once and closes: that is how the upload ends on both targets.
      await openNewBook(page)
      await backToLibrary(page)
      await expectBookInAccount(vasyl, BOOK.title)
      return vasyl
    })
    await step('And Vasyl turns on Show me on book cards on the profile', async () => {
      await openProfile(page, vasyl.name)
      await expect(showMe()).not.toBeChecked()
      await showMe().click()
      await expect(showMe()).toBeChecked()
    })
    const anya = await step('Given Anya with an account on another device', async () => {
      await fakeOpenLibrary(anyaPage, FOUND_E2E_BOOK)
      const anya = await signedInReader(anyaPage, `Anya ${run}`)
      await openLibrary(anyaPage)
      return anya
    })
    await step('When Anya finds the book in Open Library and opens its card', async () => {
      await anyaPage.getByRole('link', { name: 'Find a book' }).click()
      await anyaPage.getByRole('searchbox', { name: 'Search Open Library' }).fill(FOUND_E2E_BOOK.title)
      await anyaPage.keyboard.press('Enter')
      await anyaPage.getByRole('link', { name: new RegExp(FOUND_E2E_BOOK.title) }).first().click()
      await expect(anyaPage.getByRole('heading', { name: FOUND_E2E_BOOK.title })).toBeVisible()
    })
    await step('Then the card shows Vasyl under Readers', async () => {
      await expect(anyaPage.getByText('Readers', { exact: true })).toBeVisible()
      await expect(anyaPage.getByText(vasyl.name, { exact: true })).toBeVisible()
    })
    await step('When Anya taps Read together with Vasyl', async () => {
      await anyaPage.getByRole('button', { name: `Read together with ${vasyl.name}` }).click()
    })
    await step('Then the card says that the request is sent', async () => {
      await expect(anyaPage.getByText('Request sent')).toBeVisible()
    })
    await step('When Vasyl opens the profile again', async () => {
      await page.reload()
      await openProfile(page, vasyl.name)
    })
    await step('Then the profile shows the request of Anya for the book', async () => {
      await expect(page.getByText(`${anya.name} wants to read ${BOOK.title} together`)).toBeVisible()
    })
    await step('When Vasyl taps Accept Anya', async () => {
      await page.getByRole('button', { name: `Accept ${anya.name}` }).click()
    })
    await step('Then Anya is under Friends on the profile of Vasyl', async () => {
      await expect(page.getByText('Friends', { exact: true })).toBeVisible()
      await expect(page.getByText(anya.name, { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: `Accept ${anya.name}` })).toHaveCount(0)
    })
    await step('When Anya opens the card again', async () => {
      await anyaPage.reload()
    })
    await step('Then the card shows Vasyl as a friend', async () => {
      await expect(anyaPage.getByText('Friend', { exact: true })).toBeVisible()
    })
  })
})
