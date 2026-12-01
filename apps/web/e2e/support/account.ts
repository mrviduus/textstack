import { request, type Page } from '@playwright/test'
import { API_URL, expect, target } from './test'

/** A reader with an account. Each scenario makes its own: no scenario shares a reader. */
export interface Reader {
  email: string
  password: string
  /** The account's token, for a question to the API about what the account holds. */
  accessToken: string
}

const uniqueEmail = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@textstack.app`

/** Makes the account through the API, as the Create account form does. The scenario then signs in on the screen. */
export async function registeredReader(): Promise<Reader> {
  const reader = { email: uniqueEmail(), password: 'e2e-password-1' }
  const api = await request.newContext({ extraHTTPHeaders: { 'X-Client': 'mobile' } })
  const response = await api.post(`${API_URL}/auth/register`, { data: { ...reader, name: 'E2E Reader' } })
  expect(response.ok(), `POST /auth/register: ${response.status()}`).toBeTruthy()
  const { accessToken } = (await response.json()) as { accessToken: string }
  await api.dispose()
  return { ...reader, accessToken }
}

/** The reader signs in with the form of the app. */
export async function signInOnScreen(page: Page, reader: Reader) {
  if (target(page) === 'android') await page.getByRole('link', { name: 'Profile' }).click()
  await page.getByRole('button', { name: 'Sign in' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await dialog.getByLabel('Email').fill(reader.email)
  await dialog.getByLabel('Password').fill(reader.password)
  await dialog.getByRole('button', { name: 'Sign in' }).click()
  await expect(dialog).toBeHidden()
  if (target(page) === 'android') await page.getByRole('link', { name: 'Library' }).click()
}

/** A new reader with an account, signed in on this device. */
export async function signedInReader(page: Page): Promise<Reader> {
  const reader = await registeredReader()
  await signInOnScreen(page, reader)
  return reader
}

/** The reading positions that the account holds on the server. */
export async function accountReadingPositions(reader: Reader): Promise<unknown[]> {
  const api = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${reader.accessToken}` } })
  const response = await api.get(`${API_URL}/me/v2/reading/changes`)
  expect(response.ok(), `GET /me/v2/reading/changes: ${response.status()}`).toBeTruthy()
  const { items } = (await response.json()) as { items: unknown[] }
  await api.dispose()
  return items
}

/** Waits until the reading position of the device is on the account: a second device can then read it. */
export async function accountHasAReadingPosition(reader: Reader) {
  await expect.poll(async () => (await accountReadingPositions(reader)).length, { timeout: 60_000, message: 'a reading position on the account' }).toBeGreaterThan(0)
}
