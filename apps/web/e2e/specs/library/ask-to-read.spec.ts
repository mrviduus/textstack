import { test, expect } from '../../support/test'
import { expectBookInAccount, makeFriends, signedInReader } from '../../support/account'
import { fakeOpenLibrary, FOUND_E2E_BOOK } from '../../support/fakes'
import { backToLibrary, BOOK, expectBookAfterSync, openLibrary, openNewBook, searchOpenLibrary } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'
import { openProfile } from '../../support/telegram'

test.describe('Library', () => {
  test('Reader asks a friend to read a book, and the friend lets them', { tag: ['@story-14'] }, async ({ page, secondDevice, step }) => {
    // Two readers, and the sync passes that send the book of the first reader.
    test.slow()
    const maryPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)

    const vasyl = await step('Given Vasyl with an account has the book in the library', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      // The book opens once and closes: that is how the upload ends on both targets.
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expectBookInAccount(vasyl, BOOK.title)
      return vasyl
    })
    const mary = await step('And Mary with an account on another device is his friend', async () => {
      await fakeOpenLibrary(maryPage, FOUND_E2E_BOOK)
      const mary = await signedInReader(maryPage, `Mary ${run}`)
      // Setup, not the feature: story 11 makes friends on the screen.
      await makeFriends(mary, vasyl)
      await openLibrary(maryPage)
      return mary
    })
    await step('When Mary finds the book in Open Library and opens its card', async () => {
      await searchOpenLibrary(maryPage, FOUND_E2E_BOOK.title)
      await maryPage.getByRole('link', { name: new RegExp(FOUND_E2E_BOOK.title) }).first().click()
      await expect(maryPage.getByRole('heading', { name: FOUND_E2E_BOOK.title })).toBeVisible()
    })
    await step('Then the card shows Vasyl as a friend, with Ask to read', async () => {
      await expect(maryPage.getByRole('button', { name: `Ask ${vasyl.name} to read the book` })).toHaveText('Ask to read')
    })
    await step('When Mary taps Ask to read', async () => {
      await maryPage.getByRole('button', { name: `Ask ${vasyl.name} to read the book` }).click()
    })
    await step('Then the card says that the request is sent', async () => {
      await expect(maryPage.getByText('Request sent')).toBeVisible()
    })
    await step('When Vasyl opens the profile', async () => {
      await page.reload()
      await openProfile(page, vasyl.name)
    })
    await step('Then the profile shows the request of Mary for the book', async () => {
      await expect(page.getByText(`${mary.name} wants to read ${BOOK.title} together`)).toBeVisible()
    })
    await step('When Vasyl taps Accept next to Mary', async () => {
      await page.getByRole('button', { name: `Accept ${mary.name}` }).click()
    })
    await step('Then the profile says that Mary can read the book now', async () => {
      await expect(page.getByRole('status').filter({ hasText: `${mary.name} can read ${BOOK.title} now` })).toBeVisible()
    })
    await step('Then the library of Mary shows the book, from Vasyl', async () => {
      await openLibrary(maryPage)
      await expectBookAfterSync(maryPage, true)
      await expect(maryPage.getByText(`From ${vasyl.name}`)).toBeVisible()
    })
  })
})
