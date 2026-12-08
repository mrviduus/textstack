import { createServer, type Server } from 'node:http'
import { test } from '@playwright/test'

/**
 * A fake GitHub on the test machine, for the issues that the API makes from feedback (#1790). The e2e stack points
 * the API at it: `FEEDBACK_GITHUB_API_URL=http://host.docker.internal:4599/` (`make e2e-stack`, CI).
 */
const PORT = 4599
export interface FakeIssue { title: string; body: string; labels: string[] }

export async function fakeGitHub() {
  const issues: FakeIssue[] = []
  let down = false
  const server: Server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      if (down || req.method !== 'POST' || !/^\/repos\/[^/]+\/[^/]+\/issues$/.test(req.url ?? '')) {
        res.writeHead(down ? 503 : 404).end()
        return
      }
      issues.push(JSON.parse(raw) as FakeIssue)
      const number = issues.length
      res.writeHead(201, { 'content-type': 'application/json' })
        .end(JSON.stringify({ number, html_url: `https://github.com/e2e/issues/${number}` }))
    })
  })
  // One port for the API: two feedback scenarios that run at the same time take turns on it. The wait does not
  // count against the scenario's own time: its timeout grows by the time it waited.
  const start = Date.now()
  for (;;) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject).listen(PORT, '0.0.0.0', () => { server.off('error', reject); resolve() })
      })
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || Date.now() - start > 120_000) throw e
      await new Promise((r) => setTimeout(r, 500))
    }
  }
  const waited = Date.now() - start
  if (waited > 1000) test.info().setTimeout(test.info().timeout + waited)
  return {
    issues,
    /** GitHub does not answer (503) until `up()`. */
    down: () => { down = true },
    up: () => { down = false },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
