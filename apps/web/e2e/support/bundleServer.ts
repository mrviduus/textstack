import { createServer, type Server } from 'node:http'
import { adb } from './device'

/**
 * The local server of the test bundles (bundle.ts), at the app's `localhost:8090` through `adb reverse`. Its own
 * module with no import of test.ts, so the page fixture can stop it after each scenario.
 */
const PORT = 8090
const files = new Map<string, Buffer>()
let server: Server | undefined

/** Serves `bytes` at `path`, and maps the app's port to this server. */
export async function serveFile(path: string, bytes: Buffer) {
  files.set(path, bytes)
  if (!server) {
    server = createServer((req, res) => {
      const body = files.get(req.url ?? '')
      // The page of the app is https://localhost: the manifest needs CORS, as nginx gives it in production.
      res.writeHead(body ? 200 : 404, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' })
      res.end(body)
    })
    await new Promise<void>((resolve) => server!.listen(PORT, resolve))
    server.unref()
  }
  adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`)
}

/** After a scenario: no bundle on the server, and no path from the app to it. */
export function stopBundleServer() {
  if (!files.size) return
  files.clear()
  try { adb('reverse', '--remove', `tcp:${PORT}`) } catch { /* networkOff removed it already */ }
}
