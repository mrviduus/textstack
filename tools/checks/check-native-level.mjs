#!/usr/bin/env node
// A change to the native code of the Android app must raise `nativeLevel` (#1762, ADR-037 decision 4).
// A live update bundle goes to every phone of its level. A bundle that needs new native code would break a phone
// with the old APK, so new native code gets a new level, and a Play release follows.
//
// Native code here: tracked files under apps/android/android/ (not the synced web build), capacitor.config.ts,
// the dependencies (the plugins) in apps/android/package.json, and their versions in the pnpm catalog.
// Not native: a change of the app's versionName only, before a Play release.
//
//   node tools/checks/check-native-level.mjs [base]
//
// base: the commit to compare with. Default: the merge base with origin/main. ci.yml gives HEAD^1, the base tip
// of the pull request's merge commit (in the `docs-links` job).
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const CONFIG = 'apps/android/capacitor.config.ts'
const PACKAGE = 'apps/android/package.json'
const CATALOG = 'pnpm-workspace.yaml'
const GRADLE = 'apps/android/android/app/build.gradle'

/** The native level in a capacitor.config.ts, 0 when there is none. */
export function levelOf(config) {
  return Number(config?.match(/nativeLevel:\s*(\d+)/)?.[1] ?? 0)
}

/** name → version of the `catalog:` block of pnpm-workspace.yaml. */
function catalogOf(yaml) {
  const block = yaml?.split(/^catalog:\s*$/m)[1]?.split(/^\S/m)[0] ?? ''
  return Object.fromEntries([...block.matchAll(/^ {2}'?([^'\s:#][^':]*)'?:\s*(\S+)/gm)].map((m) => [m[1], m[2]]))
}

/**
 * Why the change is native, or [] when it is not. `read(side, path)` gives a file at 'base' or 'head' (null when
 * absent); `files` are the changed paths.
 */
export function nativeChanges(files, read) {
  const noVersion = (side) => read(side, GRADLE)?.replace(/^\s*versionName .*$/m, '')
  const why = files.filter((f) =>
    ((f.startsWith('apps/android/android/') && !f.startsWith('apps/android/android/app/src/main/assets/public/')) || f === CONFIG)
    && !(f === GRADLE && noVersion('base') === noVersion('head')))
  const deps = (side) => JSON.parse(read(side, PACKAGE) ?? '{}').dependencies ?? {}
  const [before, after] = [deps('base'), deps('head')]
  const [catBefore, catAfter] = [catalogOf(read('base', CATALOG)), catalogOf(read('head', CATALOG))]
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[name] !== after[name]) why.push(`${PACKAGE}: ${name}`)
    else if (after[name] === 'catalog:' && catBefore[name] !== catAfter[name]) why.push(`${CATALOG}: ${name} ${catBefore[name]} → ${catAfter[name]}`)
  }
  return why
}

function main() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const base = process.argv[2] ?? git('merge-base', 'origin/main', 'HEAD')
  const files = git('diff', '--name-only', '--no-renames', base, 'HEAD').split('\n').filter(Boolean)
  const read = (side, path) => {
    try { return git('show', `${side === 'base' ? base : 'HEAD'}:${path}`) } catch { return null }
  }
  const why = nativeChanges(files, read)
  const [from, to] = [levelOf(read('base', CONFIG)), levelOf(read('head', CONFIG))]
  if (why.length && to <= from) {
    console.error(`[check-native-level] native code changed, and nativeLevel stays ${to}. Raise it in ${CONFIG}; a Play release follows (docs/internal/ops/play-store-release.md):\n  ${why.join('\n  ')}`)
    process.exit(1)
  }
  console.log(why.length
    ? `[check-native-level] native code changed, nativeLevel ${from} → ${to}`
    : `[check-native-level] no native change (nativeLevel ${to})`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main()
