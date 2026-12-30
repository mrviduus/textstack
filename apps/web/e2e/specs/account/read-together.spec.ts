import { test, expect } from '../../support/test'
import { expectBookInAccount, expectReadingPositionInAccount, signedInReader } from '../../support/account'
import { fakeOpenLibrary, FOUND_E2E_BOOK } from '../../support/fakes'
import { backToLibrary, BOOK, openLibrary, openNewBook, searchOpenLibrary } from '../../support/library'
import { expectBookOpen, turnPageAndKeepThePosition } from '../../support/readingScreen'
import { openProfile } from '../../support/telegram'

test.describe('Account', () => {
  test('Reader finds another reader of the same book, and they become friends', { tag: ['@story-11'] }, async ({ page, secondDevice, step }) => {
    // Two readers, and a wait for the sync pass that sends the book of the first reader.
    test.slow()
    const anyaPage = secondDevice
    const showMe = () => page.getByLabel('Show me on book cards')
    // Every account that shows itself on the card of this book is in the list, the readers of earlier runs too.
    const run = Math.random().toString(36).slice(2, 7)

    const vasyl = await step('Given Vasyl with an account has the book in the library, and read a page of it', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      // The book opens once and closes: that is how the upload ends on both targets. A page turn gives a reading position.
      await openNewBook(page)
      await expectBookOpen(page)
      await turnPageAndKeepThePosition(page)
      await backToLibrary(page)
      await expectBookInAccount(vasyl, BOOK.title)
      await expectReadingPositionInAccount(vasyl)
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
    await step('When Anya finds the book in Open Library', async () => {
      await searchOpenLibrary(anyaPage, FOUND_E2E_BOOK.title)
    })
    await step('Then the result says how many readers have the book', async () => {
      // The readers of earlier runs count too, so the number is not known.
      const row = anyaPage.getByRole('listitem').filter({ hasText: FOUND_E2E_BOOK.title }).first()
      await expect(row).toContainText(/\d+ readers?/)
    })
    await step('When Anya opens the card of the book', async () => {
      await anyaPage.getByRole('link', { name: new RegExp(FOUND_E2E_BOOK.title) }).first().click()
      await expect(anyaPage.getByRole('heading', { name: FOUND_E2E_BOOK.title })).toBeVisible()
    })
    await step('Then the card shows Vasyl under Who reads this book', async () => {
      await expect(anyaPage.getByRole('heading', { name: 'Who reads this book' })).toBeVisible()
      await expect(anyaPage.getByText(vasyl.name, { exact: true })).toBeVisible()
    })
    await step('When Anya taps Add friend next to Vasyl', async () => {
      await anyaPage.getByRole('button', { name: `Add ${vasyl.name} as a friend` }).click()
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
      // The effect of Accept, before the tap.
      await expect(page.getByText(`${anya.name} can read your copy of ${BOOK.title}`)).toBeVisible()
    })
    await step('When Vasyl taps Accept next to Anya', async () => {
      await expect(page.getByRole('button', { name: `Accept ${anya.name}` })).toHaveText('Accept')
      await page.getByRole('button', { name: `Accept ${anya.name}` }).click()
    })
    await step('Then Anya is under Friends on the profile of Vasyl', async () => {
      await expect(page.getByRole('heading', { name: 'Friends' })).toBeVisible()
      await expect(page.getByText(anya.name, { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: `Accept ${anya.name}` })).toHaveCount(0)
    })
    await step('When Anya opens the card again', async () => {
      await anyaPage.reload()
    })
    await step('Then the card shows Vasyl as a friend, and how far he has read', async () => {
      await expect(anyaPage.getByText(new RegExp(`^${vasyl.name} · friend · \\d+%$`))).toBeVisible()
    })
  })
})
