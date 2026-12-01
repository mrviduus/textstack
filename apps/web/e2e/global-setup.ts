import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { request, type APIRequestContext } from '@playwright/test'
import { run } from './support/run'

const ROOT = join(import.meta.dirname, '../../..')
const DEFAULT_API = 'http://localhost:8080'

/** Null when the API is ready for the scenarios. If not, the reason. */
async function notReady(api: APIRequestContext, apiURL: string): Promise<string | null> {
  const health = await api.get(`${apiURL}/health`).catch(() => null)
  if (!health?.ok()) return `No API at ${apiURL}.`
  const login = await api.post(`${apiURL}/auth/test-login`, { data: { email: 'e2e-probe@textstack.app' } }).catch(() => null)
  return login?.ok() ? null : `The API at ${apiURL} has no test sign-in.`
}

/**
 * The run needs the API of this checkout, with the test sign-in. On a developer's computer the stack starts
 * here (`make e2e-stack`), so a run from an editor needs no terminal. With nothing to build, that takes some
 * seconds. The Android device is made ready by the `device` fixture (support/test.ts), only when an Android
 * scenario runs.
 */
export default async function globalSetup() {
  const apiURL = process.env.API_URL ?? DEFAULT_API
  const api = await request.newContext()
  try {
    // CI and a stack on another port are made by their owner: this run does not start one for them.
    if (process.env.CI || apiURL !== DEFAULT_API) {
      const reason = await notReady(api, apiURL)
      if (reason) throw new Error(`${reason} Run: make e2e-stack`)
      return
    }
    if (!existsSync(join(ROOT, '.env'))) throw new Error('The stack needs a .env file in the repository root. Run: cp .env.example .env')
    console.log('The stack of the scenarios (make e2e-stack). The first time it builds the images: some minutes.')
    let reason: string | null
    try {
      await run('make', ['e2e-stack'], ROOT)
      reason = await notReady(api, apiURL)
    } catch (e) {
      // An API that runs outside Docker (`dotnet run`) holds the port. If it is ready, the run uses it.
      reason = await notReady(api, apiURL)
      if (reason) throw new Error(`The stack did not start. Is Docker running? Is port 8080 free?\n${(e as Error).message}`)
      console.log('The stack did not start, but an API with the test sign-in is at this address: the run uses it.')
    }
    for (let i = 0; i < 90 && reason; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      reason = await notReady(api, apiURL)
    }
    if (reason) throw new Error(`${reason} The stack started, but the API is not ready after 3 minutes. Read: make logs`)
  } finally {
    await api.dispose()
  }
}
