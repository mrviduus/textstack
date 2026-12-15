import { test, expect } from '../../support/test'
import { expectBookInAccount, makeFriends, signedInReader } from '../../support/account'
import { fakeOpenLibrary } from '../../support/fakes'
import { backToLibrary, BOOK, openLibrary, openNewBook, searchLibrary } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// #1876: suggestions come while the reader types; no Enter, no full title (#1925: the words in any order, each typed
// from its start). A book of a friend that Open Library does not have opens a card by its title.
test.describe('Library', () => {
  test('Reader types a part of a title and sees the book of a friend, then asks to read it from its card', { tag: ['@story-14'] }, async ({ page, secondDevice, step }) => {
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
      // Open Library knows another book only: the book of Vasyl comes from the readers.
      await fakeOpenLibrary(maryPage)
      const mary = await signedInReader(maryPage, `Mary ${run}`)
      await makeFriends(mary, vasyl)
      await openLibrary(maryPage)
    })
    await step('When Mary types words of the title in another order, one of them not to its end', async () => {
      // #1925: word by word, each word the start of a word of the title.
      await searchLibrary(maryPage, 'syn e2e')
    })
    await step('Then the suggestions show the book under the books of other readers, with no Enter', async () => {
      await expect(maryPage.getByRole('heading', { name: 'Books of other readers' })).toBeVisible()
      await expect(maryPage.getByRole('link', { name: BOOK.title, exact: true })).toBeVisible()
    })
    await step('When Mary opens the book from the suggestions', async () => {
      await maryPage.getByRole('link', { name: BOOK.title, exact: true }).click()
      await expect(maryPage.getByRole('heading', { name: BOOK.title, level: 1 })).toBeVisible()
    })
    await step('Then its card shows Vasyl with Ask to read', async () => {
      const row = maryPage.getByRole('listitem').filter({ hasText: vasyl.name })
      await expect(row.getByRole('button', { name: `Ask ${vasyl.name} to read the book` })).toHaveText('Ask to read')
    })
  })
})
