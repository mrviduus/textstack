import { test } from '../../support/test'
import { signedInReader } from '../../support/account'
import { expectFeedbackChatOpens, fakeChatGpt } from '../../support/fakes'

test.describe('Account', () => {
  test('Reader with no connected assistant writes the feedback with ChatGPT', { tag: ['@story-15'] }, async ({ page, step }) => {
    await step('Given a reader with an account and no connected assistant', async () => {
      await fakeChatGpt(page)
      await signedInReader(page)
    })
    await step('When the reader taps Send feedback in the header and writes a draft', async () => {
      await page.getByRole('button', { name: 'Send feedback' }).click()
      await page.getByRole('textbox', { name: 'Tell us what\'s on your mind' }).fill('the list jumps')
    })
    await step('Then Write with your assistant opens ChatGPT, with the draft, as the book Discuss does', async () => {
      await expectFeedbackChatOpens(page, 'the list jumps', 'ChatGPT')
    })
  })
})
