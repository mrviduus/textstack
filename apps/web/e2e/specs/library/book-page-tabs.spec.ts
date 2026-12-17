import { test, expect, target } from '../../support/test'
import { pressBack } from '../../support/device'
import { signedInReader } from '../../support/account'
import { addBook, openBookPage } from '../../support/library'

// #1953: the page of a book has four tabs. The tab is in the address: Back goes to the tab before.
test.describe('Book page', () => {
  test('Reader moves between the tabs of the book page and goes back to the tab before', { tag: ['@story-1'] }, async ({ page, step }) => {
    const tab = (name: string) => page.getByRole('tab', { name })
    await step('Given a reader with an account on the page of a book', async () => {
      await signedInReader(page)
      await addBook(page)
      await openBookPage(page)
    })
    await step('Then the page shows the Chapters tab', async () => {
      await expect(tab('Chapters')).toHaveAttribute('aria-selected', 'true')
    })
    await step('When the reader opens the About tab', async () => {
      await tab('About').click()
    })
    await step('Then the page shows the language of the book', async () => {
      await expect(tab('About')).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByText('Language: en')).toBeVisible()
    })
    await step('When the reader opens the Highlights tab and goes back', async () => {
      await tab('Highlights').click()
      await expect(page.getByText('No highlights yet', { exact: false })).toBeVisible()
      if (target(page) === 'android') pressBack()
      else await page.goBack()
    })
    await step('Then the page shows the About tab again', async () => {
      await expect(tab('About')).toHaveAttribute('aria-selected', 'true')
    })
  })
})
