import { test, expect } from '../../support/test'
import { addBook, backToLibrary, openBook } from '../../support/library'
import { playHasANewVersion, playSays } from '../../support/play'
import { expectBookOpen } from '../../support/readingScreen'

test.describe('Updates from Play', () => {
  test('Reader updates the app from the library and reads while it downloads', { tag: ['@story-13', '@android'] }, async ({ page, step }) => {
    await step('Given a guest with a book open', async () => {
      await addBook(page)
      await openBook(page)
      await expectBookOpen(page)
    })
    await step('And Play has a new version of the app', async () => playHasANewVersion(page))
    await step('Then the reading screen says nothing about it', async () => {
      await expect(page.getByText('A new version of TextStack is out.')).toHaveCount(0)
    })
    await step('When the guest goes back to the library and taps Update', async () => {
      await backToLibrary(page)
      await expect(page.getByText('A new version of TextStack is out.')).toBeVisible()
      await page.getByRole('button', { name: 'Update', exact: true }).click()
    })
    await step('And the download goes on', async () => playSays(page, 'downloading'))
    await step('Then the guest can go on reading', async () => {
      await expect(page.getByText('Downloading the new version.')).toBeVisible()
      await openBook(page)
      await expectBookOpen(page)
    })
    await step('When the new version is downloaded and the guest goes back to the library', async () => {
      await playSays(page, 'ready')
      await backToLibrary(page)
    })
    await step('Then the library offers a restart', async () => {
      await expect(page.getByRole('button', { name: 'Restart', exact: true })).toBeVisible()
    })
  })
})
