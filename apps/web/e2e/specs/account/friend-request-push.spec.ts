import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from '../../support/test'
import { registeredReader, sendFriendRequest, signedInReader } from '../../support/account'
import { allowNotifications, goHome, notificationTexts, tapNotification } from '../../support/device'

test.describe('Account', () => {
  // A push through Firebase (#1796, slice 3). It needs the e2e app built with google-services.json and the local API
  // with FCM_SERVICE_ACCOUNT_JSON (apps/web/e2e/README.md). Android only: a browser gets no push.
  // With no Firebase config the e2e app has no Firebase, so it can get no push: the scenario does not run.
  const firebase = existsSync(join(import.meta.dirname, '../../../../android/android/app/google-services.json'))

  test('Reader gets a push for a new friend request while the app is closed, and opens it', { tag: ['@story-11', '@android'] }, async ({ page, step }) => {
    test.skip(!firebase, 'no apps/android/android/app/google-services.json (apps/web/e2e/README.md)')
    const text = 'Alice wants to be friends.'

    const bob = await step('Given Bob with an account allowed notifications and is shown on book cards', async () => {
      allowNotifications()
      const bob = await signedInReader(page, 'Bob')
      await page.getByRole('link', { name: 'Profile' }).click()
      // The phone's token reaches the API after the switch: the first friend action registers the phone.
      const tokenStored = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/me/v2/push-token') && r.status() === 204)
      await page.getByRole('switch', { name: 'Show me on book cards' }).click()
      await tokenStored
      return bob
    })
    await step('And Bob leaves the app for the home screen', async () => {
      await goHome()
    })
    await step('When Alice sends Bob a friend request from her device', async () => {
      await sendFriendRequest(await registeredReader('Alice'), bob)
    })
    await step('Then the phone shows a notification that Alice wants to be friends', async () => {
      await expect.poll(notificationTexts, { timeout: 60_000 }).toContain(text)
    })
    await step('When Bob taps the notification', async () => {
      tapNotification(text)
    })
    await step('Then the app opens on the profile, with the request of Alice ready to accept', async () => {
      await expect(page.getByRole('button', { name: 'Accept Alice' })).toBeVisible({ timeout: 15_000 })
    })
  })
})
