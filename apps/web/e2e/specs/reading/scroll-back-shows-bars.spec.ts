import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { chooseScrolledMode, expectBookOpen, scrollBook, topBar } from '../../support/readingScreen'

// #1855: in scrolled mode, a scroll back up shows the bars, as in a web page. Android only: on a computer any
// move of the mouse shows the bars, so a scroll with the mouse wheel cannot show the rule.
test.describe('Scroll a book', () => {
  test('Reader scrolls on, the bars hide; scrolls back up, the bars come back', { tag: ['@story-1', '@android'] }, async ({ page, step }) => {
    await step('Given a reader with a book open on the reading screen in scrolled mode', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await chooseScrolledMode(page)
    })
    await step('When the reader scrolls on', async () => {
      scrollBook('down')
    })
    await step('Then the bars hide', async () => {
      await expect(topBar(page)).not.toBeInViewport()
    })
    await step('When the reader scrolls back up', async () => {
      scrollBook('up')
    })
    await step('Then the bars show again', async () => {
      await expect(topBar(page)).toBeInViewport()
    })
  })
})
