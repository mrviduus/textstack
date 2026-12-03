import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openProfile, telegramSendsStart } from '../../support/telegram'

test.describe('Account', () => {
  test('Reader connects Telegram to the account and disconnects it', { tag: ['@story-10'] }, async ({ page, step }) => {
    const connect = () => page.getByRole('button', { name: 'Connect Telegram' })
    let botLink = ''

    await step('Given a reader with an account on the Profile tab', async () => {
      await signedInReader(page)
      await openProfile(page)
    })
    await step('When the reader taps Connect Telegram', async () => {
      await connect().click()
      botLink = (await page.getByRole('link', { name: 'Open Telegram' }).getAttribute('href')) ?? ''
    })
    await step('And the reader presses Start in the TextStack bot', async () => {
      await telegramSendsStart(botLink)
    })
    await step('Then the Profile tab shows that Telegram is connected', async () => {
      await expect(page.getByText('Telegram connected')).toBeVisible()
    })
    await step('When the reader taps Disconnect', async () => {
      await page.getByRole('button', { name: 'Disconnect Telegram' }).click()
    })
    await step('Then the Profile tab offers to connect Telegram again', async () => {
      await expect(connect()).toBeVisible()
    })
  })
})
