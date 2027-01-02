// Our nginx config over apps/web/dist, for the checks of what the website answers (check-sitemaps, check-static-pages).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const fail = (why) => { throw new Error(why) }

/** Our nginx config in a container. The image is the one of apps/admin/Dockerfile. */
export function startNginx() {
  const dist = join(ROOT, 'apps/web/dist')
  if (!existsSync(join(dist, 'index.html'))) fail('no apps/web/dist: run `pnpm -C apps/web build` first')
  const conf = readFileSync(join(ROOT, 'infra/nginx/textstack.conf'), 'utf8')
  const image = readFileSync(join(ROOT, 'apps/admin/Dockerfile'), 'utf8').match(/^FROM (nginx\S+)/m)[1]
  const file = join(mkdtempSync(join(tmpdir(), 'sitemaps-')), 'site.conf')
  // The last server (textstack.dev over TLS) needs certificates that are only on the server.
  const http = conf.replace(/\nserver \{\n\s+listen 443[\s\S]*$/, '\n')
  if (http === conf) fail('the TLS server of textstack.conf was not found')
  writeFileSync(file, http, { mode: 0o644 })
  const id = execFileSync('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::80', '-v', `${file}:/etc/nginx/conf.d/default.conf:ro`,
    '-v', `${dist}:${conf.match(/^\s*root (\S+\/web\/dist);/m)[1]}:ro`, image], { encoding: 'utf8' }).trim()
  const stop = () => execFileSync('docker', ['rm', '-f', id], { stdio: 'ignore' })
  try {
    return { base: `http://localhost:${execFileSync('docker', ['port', id, '80'], { encoding: 'utf8' }).trim().split(':').pop()}`, stop }
  } catch (e) { stop(); throw e }
}

/** A GET that follows no redirect. It tries again while nginx starts. */
export const get = async (base, path) => {
  for (let tries = 1; ; tries++) {
    try { return await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15_000) }) }
    catch (e) { if (tries === 5) throw new Error(`${path}: ${e.cause?.message ?? e.message}`); await new Promise((r) => setTimeout(r, 500 * tries)) }
  }
}
