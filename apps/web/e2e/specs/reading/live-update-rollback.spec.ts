import { openTextStackAgain, test } from '../../support/test'
import { expectBundleDownloaded, expectBundleOnProfile, publishBrokenBundle } from '../../support/bundle'
import { expectFirstRun } from '../../support/library'

test.describe('Live updates', () => {
  test('A broken bundle rolls back', { tag: ['@story-13', '@android'] }, async ({ page, step }) => {
    // The rollback comes after the plugin's readyTimeout (30 s): more than the usual test time.
    test.slow()
    await step('Given a guest who opens TextStack for the first time', async () => {
      await expectFirstRun(page)
    })
    const id = await step('And TextStack has a broken bundle of the app', async () => publishBrokenBundle())
    page = await step('When the guest opens TextStack again', async () => {
      const again = await openTextStackAgain(page)
      await expectBundleDownloaded(again, id)
      return again
    })
    page = await step('And the guest opens TextStack again, and the broken bundle does not start', async () => openTextStackAgain(page))
    await step('Then the app opens with the bundle of the APK', async () => {
      await expectFirstRun(page)
      await expectBundleOnProfile(page, null)
    })
    page = await step('When the guest opens TextStack again', async () => openTextStackAgain(page))
    await step('Then the app does not take the broken bundle again', async () => {
      await expectBundleOnProfile(page, null)
    })
  })
})
