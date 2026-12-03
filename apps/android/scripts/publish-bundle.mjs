#!/usr/bin/env node
// Publishes a live update bundle of the Android app (#1762, ADR-037). images.yml runs it on every deploy.
//
//   node apps/android/scripts/publish-bundle.mjs <public dir> <out dir>
//
// <public dir> is apps/android/android/app/src/main/assets/public after `cap sync android`: the web build plus
// cordova.js and cordova_plugins.js, as in the APK. The script writes <out dir>/android-bundles/<level>/:
// `<id>.zip` and `manifest.json` ({ id, nativeLevel, checksum, signature, buildTime }, as liveUpdate.ts reads it).
//
// - id: a hash of the file tree (paths and contents). The same build gives the same id, so a backend-only
//   deploy gives the phones nothing new.
// - The zip is deterministic: sorted entries, one fixed time, no extra fields. The same tree gives the same bytes.
//   This matters: nginx and the edge cache `<id>.zip` as immutable.
// - checksum: SHA-256 of the zip, hex. signature: SHA256withRSA (PKCS#1 v1.5) of the zip, base64.
// - buildTime: BUILD_TIME, the same value that the build put in the bundle (vite.config.ts). The app takes only
//   a bundle newer than its own, so a new APK never takes an older bundle.
//
// The private key (PEM) comes from ANDROID_BUNDLE_SIGNING_KEY. With no key, the script publishes nothing and
// exits 0. The key must match apps/android/live-update.pub.pem, the key in the APK: else the script fails,
// because every phone would refuse the bundle.
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, sign, verify } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'

const [root, out] = process.argv.slice(2)
if (!root || !out) {
  console.error('usage: publish-bundle.mjs <public dir> <out dir>')
  process.exit(2)
}
const key = process.env.ANDROID_BUNDLE_SIGNING_KEY
if (!key) {
  console.log('[publish-bundle] ANDROID_BUNDLE_SIGNING_KEY is not set: no bundle is published.')
  process.exit(0)
}
const buildTime = process.env.BUILD_TIME
if (!buildTime || Number.isNaN(Date.parse(buildTime))) throw new Error('BUILD_TIME (ISO) is not set: give the build and this script the same value.')
for (const f of ['index.html', 'cordova.js', 'cordova_plugins.js', 'reader/frame.html']) {
  if (!existsSync(join(root, f))) throw new Error(`${root} has no ${f}: run the android build and \`cap sync android\` first.`)
}

const config = readFileSync(new URL('../capacitor.config.ts', import.meta.url), 'utf8')
const level = Number(config.match(/nativeLevel:\s*(\d+)/)?.[1])
if (!Number.isInteger(level) || level < 1) throw new Error('capacitor.config.ts has no nativeLevel')

const publicKey = readFileSync(new URL('../live-update.pub.pem', import.meta.url), 'utf8').trim()
if (createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString().trim() !== publicKey) {
  throw new Error('ANDROID_BUNDLE_SIGNING_KEY does not match apps/android/live-update.pub.pem')
}

const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .map((d) => relative(root, join(d.parentPath, d.name)).split(sep).join('/'))
  .sort()
  .map((name) => ({ name, data: readFileSync(join(root, name)) }))

const tree = createHash('sha256')
for (const f of files) tree.update(`${f.name}\0${createHash('sha256').update(f.data).digest('hex')}\n`)
const id = tree.digest('hex').slice(0, 16)

const zip = makeZip(files)
const manifest = {
  id,
  nativeLevel: level,
  checksum: createHash('sha256').update(zip).digest('hex'),
  signature: sign('sha256', zip, key).toString('base64'),
  buildTime,
}
if (!verify('sha256', zip, publicKey, Buffer.from(manifest.signature, 'base64'))) throw new Error('the signature does not verify')

const dir = join(out, 'android-bundles', String(level))
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, `${id}.zip`), zip)
writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest)}\n`)
// A broken zip is refused by every phone: test it here, before the deploy.
execFileSync('unzip', ['-tq', join(dir, `${id}.zip`)], { stdio: 'inherit' })
console.log(`[publish-bundle] level ${level}, bundle ${id}: ${files.length} files, ${(zip.length / 1048576).toFixed(1)} MB → ${dir}`)

/** A plain zip (no zip64: under 65535 files and 4 GB). Deflate where it is smaller, else stored. */
function makeZip(entries) {
  if (entries.length >= 0xffff) throw new Error('too many files for a zip without zip64')
  const DOS_DATE = (1 << 5) | 1 // 1980-01-01; DOS time 00:00 = 0
  const UTF8 = 0x0800
  const locals = []
  const centrals = []
  let offset = 0
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8')
    const deflated = deflateRawSync(data, { level: 9 })
    const stored = deflated.length >= data.length
    const body = stored ? data : deflated
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0) // version needed
    common.writeUInt16LE(UTF8, 2)
    common.writeUInt16LE(stored ? 0 : 8, 4)
    common.writeUInt16LE(0, 6)
    common.writeUInt16LE(DOS_DATE, 8)
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(body.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(nameBytes.length, 22)
    common.writeUInt16LE(0, 24) // extra length
    const local = Buffer.concat([u32(0x04034b50), common, nameBytes, body])
    const central = Buffer.concat([
      u32(0x02014b50), u16(20), common, u16(0) /* comment */, u16(0) /* disk */, u16(0), u32(0), u32(offset), nameBytes,
    ])
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cd.length), u32(offset), u16(0),
  ])
  return Buffer.concat([...locals, cd, end])
}

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b }
