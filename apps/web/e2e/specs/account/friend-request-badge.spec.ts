import { test, expect } from '../../support/test'
import { registeredReader, sendFriendRequest, signedInReader } from '../../support/account'
import { openLibrary } from '../../support/library'

test.describe('Account', () => {
  // The count is on the Profile tab of the tab bar: the Android app shows it at every width (#1796, slice 1).
  test('Reader sees a new friend request on the Profile tab without opening the profile', { tag: ['@story-11', '@android'] }, async ({ page, step }) => {
    const profileTab = () => page.getByRole('link', { name: 'Profile' })

    const bob = await step('Given Bob with an account has the app open on the library', async () => {
      const bob = await signedInReader(page, 'Bob')
      await openLibrary(page)
      await expect(profileTab()).not.toHaveAccessibleDescription(/Friend requests/)
      return bob
    })
    await step('When Alice sends Bob a friend request from her device', async () => {
      await sendFriendRequest(await registeredReader('Alice'), bob)
    })
    await step('Then the Profile tab shows that one request waits, and Bob opened nothing', async () => {
      // The app asks again while it is open: no tap and no new page are needed.
      await expect(profileTab()).toHaveAccessibleDescription('Friend requests: 1', { timeout: 45_000 })
      await expect(page).toHaveURL(/\/library\/?$/)
    })
  })
})
