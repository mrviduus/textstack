import { test, expect } from '../../support/test'
import { starLight, starsPicture } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('Landing page', () => {
  test('Guest moves the mouse over the page, and the stars near it get brighter', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    const at = { x: 640, y: 400 }
    let atRest = ''
    let light = 0
    await step('Given a guest at the steps of the landing page', async () => {
      await page.getByRole('heading', { name: 'How it works.' }).scrollIntoViewIfNeeded()
      atRest = await starsPicture(page)
      light = await starLight(page, at)
    })
    await step('When the guest moves the mouse', async () => {
      await page.mouse.move(at.x, at.y, { steps: 5 })
    })
    await step('Then the stars near the mouse get brighter', async () => {
      await expect.poll(() => starLight(page, at)).toBeGreaterThan(light + 40)
    })
    await step('When the guest pauses the motion and moves the mouse again', async () => {
      await page.getByRole('button', { name: 'Pause motion' }).click()
      await page.mouse.move(at.x, at.y, { steps: 5 })
    })
    await step('Then the stars are at rest', async () => {
      await expect.poll(() => starsPicture(page)).toBe(atRest)
    })
    await step('When the guest selects Start reading, over the stars', async () => {
      await page.getByRole('link', { name: 'Start reading' }).last().click()
    })
    await step('Then TextStack shows the library', async () => {
      await expect(page).toHaveURL(/\/en\/library\/?$/)
    })
  })
})
