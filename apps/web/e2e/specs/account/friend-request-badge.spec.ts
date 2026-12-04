import { test, expect } from '../../support/test'
import { registeredReader, sendFriendRequest, signedInReader } from '../../support/account'
import { openLibrary } from '../../support/library'

test.describe('Account', () => {
  // The count is on the Profile tab of the tab bar: the Android app shows it at every width (#1796, slices 1 and 2).
  test('Reader sees a new friend request while the app is open, and opens it from the notice', { tag: ['@story-11', '@android'] }, async ({ page, step }) => {
    const profileTab = () => page.getByRole('link', { name: 'Profile' })
    const notice = () => page.getByRole('status').filter({ hasText: 'Alice wants to be friends' })

    const bob = await step('Given Bob with an account has the app open on the library', async () => {
      // The app's first look at the requests: a request that is there already gets no notice, so Alice sends after it.
      const firstLook = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/me/v2/friends'))
      const bob = await signedInReader(page, 'Bob')
      await openLibrary(page)
      await firstLook
      await expect(profileTab()).not.toHaveAccessibleDescription(/Friend requests/)
      return bob
    })
    await step('When Alice sends Bob a friend request from her device', async () => {
      await sendFriendRequest(await registeredReader('Alice'), bob)
    })
    await step('Then a notice says that Alice wants to be friends, and the Profile tab counts one request', async () => {
      // The app asks again while it is open: no tap and no new page are needed.
      await expect(notice()).toBeVisible({ timeout: 45_000 })
      await expect(profileTab()).toHaveAccessibleDescription('Friend requests: 1')
      await expect(page).toHaveURL(/\/library\/?$/)
    })
    await step('When Bob taps Open on the notice', async () => {
      await notice().getByRole('button', { name: 'Open' }).click()
    })
    await step('Then the profile shows the request of Alice, ready to accept', async () => {
      await expect(page.getByText('Alice wants to be friends')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Accept Alice' })).toBeVisible()
    })
  })
})
