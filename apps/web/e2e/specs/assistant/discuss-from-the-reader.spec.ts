import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { expectTheChatOpensOnTheBook, fakeAssistant } from '../../support/fakes'
import { BOOK, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

test.describe('Discuss from the reader', () => {
  test('Reader opens a talk with the assistant in the middle of a chapter, with no chapter shared', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a connected assistant and a book open on the reading screen', async () => {
      await fakeAssistant(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const shares: string[] = []
    page.on('request', (r) => { if (r.method() === 'POST' && /\/me\/v2\/books\/[0-9a-f-]{36}\/shares$/.test(r.url())) shares.push(r.url()) })
    await step('When the reader opens Discuss with your assistant in the bar of the reading screen', async () => {
      await page.getByRole('button', { name: 'Discuss with your assistant' }).click()
    })
    const chapter = page.getByRole('menuitem', { name: /Discuss current chapter/ })
    await step('Then the reading screen offers to discuss the chapter the reader is in', async () => {
      await expect(chapter).toContainText('The Pond')
    })
    await step('And the chat of the assistant opens with the book and the chapter, and no chapter text is shared (on Android the check stops at the menu item)', async () => {
      await expectTheChatOpensOnTheBook(page, chapter, { book: BOOK.title, chapter: 'The Pond' })
      expect(shares).toEqual([])
    })
  })
})
