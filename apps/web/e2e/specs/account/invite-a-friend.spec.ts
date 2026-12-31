import { test, expect } from '../../support/test'
import { newEmail, signedInReader } from '../../support/account'
import { openLibrary } from '../../support/library'
import { openProfile } from '../../support/telegram'

test.describe('Account', () => {
  test('Reader invites a friend by a link, the friend makes an account, and the two are friends', { tag: ['@story-18'] }, async ({ page, secondDevice, step }) => {
    const olehPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)

    const anya = await step('Given Anya has an account, and other readers cannot find her', () => signedInReader(page, `Anya ${run}`))
    const link = await step('When she taps Invite a friend on her profile', async () => {
      await openProfile(page, anya.name)
      await page.getByRole('button', { name: 'Invite a friend' }).click()
      const telegram = await page.getByRole('link', { name: 'Telegram', exact: true }).getAttribute('href')
      return new URL(new URL(telegram!).searchParams.get('url')!)
    })
    const open = () => olehPage.goto(`${link.pathname}${link.hash}`)
    await step('Then Oleh, with no account, sees her name by the link', async () => {
      await open()
      await expect(olehPage.getByRole('heading', { name: `${anya.name} invites you to TextStack` })).toBeVisible()
    })
    await step('When he taps Connect and makes an account', async () => {
      await olehPage.getByRole('button', { name: 'Create an account to connect' }).click()
      const dialog = olehPage.getByRole('dialog', { name: 'Create account' })
      await dialog.getByLabel('Name').fill(`Oleh ${run}`)
      await dialog.getByLabel('Email').fill(newEmail())
      await dialog.getByLabel('Password').fill('e2e-password-1')
      await dialog.getByRole('button', { name: 'Create account' }).click()
    })
    await step('Then the request goes by itself', async () => {
      await expect(olehPage.getByText(`${anya.name} needs to accept it.`)).toBeVisible()
    })
    await step('And Anya accepts it: the two are friends', async () => {
      // On the web the profile is a dialog: a new load closes it and brings the request.
      await page.reload()
      await openProfile(page, anya.name)
      await page.getByRole('button', { name: `Accept Oleh ${run}` }).click()
      await expect(page.getByRole('button', { name: `Remove Oleh ${run}` })).toBeVisible()
    })
    await step('When Anya turns the link off', async () => {
      await page.getByRole('button', { name: 'Invite a friend' }).click()
      await page.getByRole('button', { name: 'Turn this link off' }).click()
      await expect(page.getByText(/^The link is off/)).toBeVisible()
    })
    await step('Then the link shows nobody', async () => {
      await openLibrary(olehPage)
      await open()
      await expect(olehPage.getByText(/^This link does not work any more/)).toBeVisible()
    })
  })
})
