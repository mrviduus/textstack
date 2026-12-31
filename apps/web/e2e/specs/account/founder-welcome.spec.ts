import { test, expect, target } from '../../support/test'
import { founderHasAccount, registeredReader, trySignIn } from '../../support/account'
import { openProfile } from '../../support/telegram'

test.describe('Account', () => {
  test('New reader gets a welcome from the founder and adds the founder as a friend', { tag: ['@story-19'] }, async ({ page, step }) => {
    const android = target(page) === 'android'
    const waiting = () => (android ? page.getByRole('link', { name: 'Profile', exact: true }) : page.locator('button.user-menu__trigger'))
    const welcome = () => page.getByRole('dialog', { name: 'Welcome!' })

    const anya = await step('Given Anya has made an account', async () => {
      await founderHasAccount('Vasyl')
      return registeredReader('Anya', false)
    })
    await step('When she signs in and opens the profile', async () => {
      await trySignIn(page, anya)
      // The Android app signs in on the profile: it is open already.
      if (android) return
      await expect(waiting()).toHaveAccessibleDescription('New messages: 1')
      await openProfile(page, anya.name)
    })
    await step('Then the welcome of the founder opens', async () => {
      await expect(welcome().getByText(/^I'm glad you're here/)).toBeVisible()
    })
    await step('When she adds the founder as a friend', async () => {
      await welcome().getByRole('button', { name: 'Add Vasyl as a friend' }).click()
    })
    await step('Then the two are friends at once, and no message is new', async () => {
      await expect(welcome().getByRole('status')).toHaveText('Friend')
      await welcome().getByRole('button', { name: 'Close' }).click()
      await expect(page.getByRole('button', { name: 'Remove Vasyl' })).toBeVisible()
      await expect(waiting()).not.toHaveAccessibleDescription(/New messages/)
    })
    await step('And the message stays on the profile, to read again', async () => {
      await page.getByRole('button', { name: /^Welcome!/ }).click()
      await expect(welcome()).toBeVisible()
    })
  })
})
