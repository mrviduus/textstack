import { test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { expectTheChatOpens, fakeAssistant } from '../../support/fakes'
import { BOOK, openNewBook } from '../../support/library'
import { expectBookOpen, openSideMenu } from '../../support/readingScreen'

test.describe('Discuss from the reader', () => {
  test('Reader shares the chapter they are in from the bar of the reading screen and opens the chat', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a connected assistant and a book open on the reading screen', async () => {
      await fakeAssistant(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const shared = await step('When the reader taps the logo of their assistant in the bar, in the middle of the first chapter', async () => {
      const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/me\/v2\/books\/[0-9a-f-]{36}\/shares$/.test(r.url()))
      // #1938: the button names the connected assistant (its logo is drawn).
      if (target(page) === 'android') await openSideMenu(page)
      await page.getByRole('button', { name: /^Discuss with (Claude|ChatGPT)$/ }).click()
      return (await sent).postDataJSON() as { chapterTitle: string; chapterKey: string }
    })
    await step('Then the chapter the reader is in is shared', async () => {
      expect(shared.chapterTitle).toBe('The Pond')
      await expect(page.getByText('The chapter is shared with your assistant.')).toBeVisible()
    })
    await step('And the chat of the assistant opens with the book and the chapter, and asks the assistant to read the shared chapter', async () => {
      await expectTheChatOpens(page, { book: BOOK.title, chapter: 'The Pond' })
    })
  })
})
