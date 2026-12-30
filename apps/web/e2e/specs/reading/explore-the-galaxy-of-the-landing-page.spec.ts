import { test, expect } from '../../support/test'
import { expectLevel, explore, galaxy } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('The galaxy of the landing page', () => {
  test('Guest goes from the library to a shelf and a book, and back', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest at the galaxy of the landing page', async () => {
      await expectLevel(page, 'Library', 'Beyond the last page.')
    })
    await step('When the guest selects each shelf', async () => {
      for (const shelf of ['Philosophy', 'Science', 'Technology', 'Sci-Fi', 'Fiction']) {
        await explore(page, shelf)
        await expectLevel(page, 'Shelf', shelf)
        if (shelf !== 'Fiction') await explore(page, 'Library')
      }
    })
    await step('And a book of the last shelf', async () => {
      await explore(page, 'The Plague')
    })
    await step('Then the book opens, with a question to explore', async () => {
      await expectLevel(page, 'Book', 'The Plague')
      await expect(galaxy(page).getByRole('heading', { name: 'A question to explore' })).toBeVisible()
    })
    await step('When the guest selects the insight', async () => {
      await explore(page, 'Insight')
    })
    await step('Then the insight shows, and the book stays open', async () => {
      await expect(galaxy(page).getByText('Solidarity can be understood as a commitment to action')).toBeVisible()
      await expectLevel(page, 'Book', 'The Plague')
    })
    await step('When the guest goes back to the shelf, and to the library', async () => {
      await explore(page, 'Shelf')
      await expectLevel(page, 'Shelf', 'Fiction')
      await explore(page, 'Library')
    })
    await step('Then the galaxy shows the library again', async () => {
      await expectLevel(page, 'Library', 'Beyond the last page.')
    })
    await step('When the guest opens a shelf with the keyboard', async () => {
      await galaxy(page).getByRole('button', { name: 'Science', exact: true }).focus()
      await page.keyboard.press('Enter')
    })
    await step('Then the shelf opens, and the focus is on its step of the trail', async () => {
      await expectLevel(page, 'Shelf', 'Science')
      await expect(galaxy(page).getByRole('button', { name: 'Shelf' })).toBeFocused()
    })
    await step('When the guest turns the mouse wheel over the galaxy', async () => {
      await galaxy(page).locator('canvas').hover({ position: { x: 5, y: 5 } })
      await page.mouse.wheel(0, 400)
    })
    await step('Then the page scrolls, and the level stays', async () => {
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300)
      await expectLevel(page, 'Shelf', 'Science')
    })
  })
})
