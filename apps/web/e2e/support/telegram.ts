import type { Page } from '@playwright/test'
import { API_URL, expect, target } from './test'

/** The secret of the e2e stack (`make e2e-stack`, CI). Telegram sends it with every update. */
export const TELEGRAM_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET ?? 'e2e-telegram-secret'

/** The profile, the way a reader goes: the Profile tab in the Android app; the user menu's "Edit profile" on the web. */
export async function openProfile(page: Page, name = 'E2E Reader') {
  if (target(page) === 'android') {
    await page.getByRole('link', { name: /(^| )Profile$/ }).click()
  } else {
    await page.getByRole('button', { name }).click()
    await page.getByRole('button', { name: 'Edit profile' }).click()
  }
}

/**
 * The reader presses Start in the bot. Telegram then posts the update to the webhook with the code of the link
 * (`t.me/<bot>?start=<code>`). The test posts it in place of Telegram.
 */
export async function telegramSendsStart(botLink: string) {
  const code = new URL(botLink).searchParams.get('start')
  expect(code).toBeTruthy()
  const response = await fetch(`${API_URL}/telegram/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': TELEGRAM_SECRET },
    body: JSON.stringify({ update_id: 1, message: { message_id: 1, date: 0, chat: { id: 777000123, type: 'private' }, text: `/start ${code}` } }),
  })
  expect(response.status).toBe(200)
}
