import { test, expect } from '../../support/test'
import { expectBookInAccount, signedInReader } from '../../support/account'
import { backToLibrary, BOOK, bookInLibrary, bookOption, expectBookAfterSync, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'
import { openProfile } from '../../support/telegram'

test.describe('Account', () => {
  test('Reader publishes a book, a visitor sees it by the link and connects, and the reader takes it back', { tag: ['@story-17'] }, async ({ page, secondDevice, step }) => {
    // Two readers, and the sync pass that sends the book.
    test.slow()
    const anyaPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)
    const sheet = () => page.getByRole('dialog', { name: 'Public profile' })

    const vasyl = await step('Given Vasyl with an account has the book in the library', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      // The book opens once and closes: that is how the upload ends on both targets.
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expectBookInAccount(vasyl, BOOK.title)
      return vasyl
    })
    await step('When Vasyl opens the book menu and taps Public profile', async () => {
      await bookOption(page, 'Public profile')
    })
    await step('Then he sees what others will see: his name and the book', async () => {
      const preview = sheet().getByRole('group', { name: 'What others see' })
      await expect(preview.getByText(vasyl.name)).toBeVisible()
      await expect(preview.getByText(BOOK.title)).toBeVisible()
    })
    const link = await step('When he publishes the book', async () => {
      await sheet().getByRole('button', { name: 'Publish' }).click()
      const open = sheet().getByRole('link', { name: 'See my public profile' })
      await expect(open).toBeVisible()
      const link = (await open.getAttribute('href'))!
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await open.click()
      // The page starts at its top, also from a library that was scrolled.
      await expect(page.getByText('This is your public profile.')).toBeInViewport()
      return link
    })
    await step('Then a visitor with no account sees his name and the book by the link', async () => {
      await anyaPage.goto(link)
      await expect(anyaPage.getByRole('heading', { name: vasyl.name })).toBeVisible()
      await expect(anyaPage.getByText(BOOK.title)).toBeVisible()
      await expect(anyaPage.getByRole('button', { name: 'Create an account to connect' })).toBeVisible()
    })
    const anya = await step('When Anya signs in and taps Connect there', async () => {
      const anya = await signedInReader(anyaPage, `Anya ${run}`)
      await anyaPage.goto(link)
      await anyaPage.getByRole('button', { name: `Connect with ${vasyl.name}` }).click()
      await expect(anyaPage.getByText('Request sent')).toBeVisible()
      return anya
    })
    await step('And Vasyl accepts', async () => {
      await openLibrary(page)
      await openProfile(page, vasyl.name)
      await expect(page.getByText('If you accept, you are friends. None of your books is shared.')).toBeVisible()
      await page.getByRole('button', { name: `Accept ${anya.name}` }).click()
      await expect(page.getByRole('button', { name: `Remove ${anya.name}` })).toBeVisible()
    })
    await step('Then they are friends, and Anya did not get the book', async () => {
      await openLibrary(anyaPage)
      await expectBookAfterSync(anyaPage, false)
    })
    await step('When Vasyl takes the book back on his public profile', async () => {
      await page.getByRole('link', { name: /Public profile/ }).click()
      await page.getByRole('button', { name: `Take ${BOOK.title} back` }).click()
      await expect(page.getByText(/^Nothing is public yet/)).toBeVisible()
    })
    await step('Then the link shows nothing', async () => {
      await anyaPage.goto(link)
      await expect(anyaPage.getByText('There is no public profile here.')).toBeVisible()
    })
    await step('And Vasyl still has the book', async () => {
      await openLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
    })
  })
})
