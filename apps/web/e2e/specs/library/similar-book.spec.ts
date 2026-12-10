import { test, expect } from '../../support/test'
import { expectBookInAccount, makeFriends, signedInReader } from '../../support/account'
import { fakeOpenLibrary, FOUND_E2E_VOLUME } from '../../support/fakes'
import { backToLibrary, BOOK, openLibrary, openNewBook, searchOpenLibrary } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// #1875: the titles of a friend's book and of the Open Library card differ a little (case, a subtitle, a volume).
test.describe('Library', () => {
  test('Reader opens a book card whose title differs a little from the book of a friend, and sees the friend with the similar book', { tag: ['@story-14'] }, async ({ page, secondDevice, step }) => {
    test.slow()
    const maryPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)

    const vasyl = await step('Given Vasyl with an account has the book in the library', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expectBookInAccount(vasyl, BOOK.title)
      return vasyl
    })
    await step('And Mary with an account on another device is his friend', async () => {
      await fakeOpenLibrary(maryPage, FOUND_E2E_VOLUME)
      const mary = await signedInReader(maryPage, `Mary ${run}`)
      await makeFriends(mary, vasyl)
      await openLibrary(maryPage)
    })
    await step('When Mary finds the book in Open Library under a title with a subtitle and opens its card', async () => {
      await searchOpenLibrary(maryPage, FOUND_E2E_VOLUME.title)
      await maryPage.getByRole('link', { name: new RegExp(FOUND_E2E_VOLUME.title) }).first().click()
      await expect(maryPage.getByRole('heading', { name: FOUND_E2E_VOLUME.title })).toBeVisible()
    })
    await step('Then the card shows Vasyl with his own title as a similar book, and Ask to read', async () => {
      // Other readers of the book may show too (each scenario makes its own): only the row of Vasyl counts.
      const row = maryPage.getByRole('listitem').filter({ hasText: vasyl.name })
      await expect(row.getByText(`Similar book: ${BOOK.title}`)).toBeVisible()
      await expect(row.getByRole('button', { name: `Ask ${vasyl.name} to read the book` })).toHaveText('Ask to read')
    })
  })
})
