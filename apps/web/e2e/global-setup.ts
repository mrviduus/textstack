import { request } from '@playwright/test'
import { adb, PKG, mapApi } from './support/device'

/** Fails early, with the command that fixes it, when the run has no API or no Android app. */
export default async function globalSetup() {
  const apiURL = process.env.API_URL ?? 'http://localhost:8080'
  const api = await request.newContext()
  const health = await api.get(`${apiURL}/health`).catch(() => null)
  if (!health?.ok()) throw new Error(`No API at ${apiURL}. Run: make e2e-stack`)
  const login = await api.post(`${apiURL}/auth/test-login`, { data: { email: 'e2e-probe@textstack.app' } })
  if (!login.ok()) throw new Error(`The API at ${apiURL} has no test sign-in (${login.status()}). Run: make e2e-stack`)
  await api.dispose()

  if (process.env.E2E_TARGET !== 'android') return
  let packages = ''
  try { packages = adb('shell', 'pm', 'list', 'packages', PKG) } catch { /* no device */ }
  if (!packages.includes(PKG)) throw new Error(`No Android device with the app ${PKG}. Run: pnpm e2e:android:setup`)
  mapApi()
}
