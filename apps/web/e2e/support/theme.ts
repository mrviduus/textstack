import type { Locator, Page } from '@playwright/test'
import { openProfile } from './telegram'
import { target } from './test'

/** Where the reader chooses the theme: the chips of the Profile tab in the app, the button of the header on a wide web page (the home page has none). */
export async function openThemeChoice(page: Page) {
  if (target(page) === 'android') await openProfile(page)
  else await page.getByRole('link', { name: 'Library', exact: true }).first().click()
}

const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Theme' }).getByRole('button', { name, exact: true })
const headerButton = (page: Page) => page.getByRole('button', { name: /^Switch to (light|dark) mode$/ })

/** A new reader on the web has the light theme. The app follows the phone, so the reader chooses it there. */
export async function startInLightTheme(page: Page) {
  if (target(page) === 'android') await chip(page, 'Light').click()
}

export async function chooseDarkTheme(page: Page) {
  await (target(page) === 'android' ? chip(page, 'Dark') : headerButton(page)).click()
}

/**
 * From the light theme to the dark one and back, the second tap while the new theme still spreads. The mouse taps the point:
 * a click on the button waits until the wave ends.
 */
export async function changeThemeInTheMiddle(page: Page) {
  const android = target(page) === 'android'
  const point = async (place: Locator) => {
    const box = (await place.boundingBox())!
    return [box.x + box.width / 2, box.y + box.height / 2] as const
  }
  const back = await point(android ? chip(page, 'Light') : headerButton(page))
  await chooseDarkTheme(page)
  await page.waitForFunction(() => document.getAnimations().some((a) => (a.effect as KeyframeEffect).pseudoElement === '::view-transition-new(root)'), null, { polling: 20 })
  await page.mouse.click(...back)
}

/** Two taps in a row, before the first wave starts: from the dark theme to the light one and back. */
export async function changeThemeTwoTimesFast(page: Page) {
  if (target(page) === 'android') {
    await chip(page, 'Light').click()
    await chip(page, 'Dark').click()
  } else await headerButton(page).dblclick()
}
