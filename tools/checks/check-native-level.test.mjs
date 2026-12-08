import { describe, expect, it } from 'vitest'
import { levelOf, nativeChanges } from './check-native-level.mjs'

const pkg = (deps) => JSON.stringify({ dependencies: deps })
const catalog = (version) => `packages:\n  - apps/android\n\ncatalog:\n  # plugins\n  '@capacitor/app': ${version}\n  react: 19.2.3\n\nminimumReleaseAgeExclude:\n  - vite@6.4.5\n`
const files = (base, head) => (side, path) => (side === 'base' ? base : head)[path] ?? null
const same = { 'apps/android/package.json': pkg({ '@capacitor/app': 'catalog:' }), 'pnpm-workspace.yaml': catalog('8.1.2') }

describe('check-native-level', () => {
  it('nativeChanges_WebAndSyncedBundleOnly_IsNotNative', () => {
    const changed = ['apps/web/src/main.tsx', 'apps/android/android/app/src/main/assets/public/index.html']
    expect(nativeChanges(changed, files(same, same))).toEqual([])
  })

  it('nativeChanges_JavaOrConfig_IsNative', () => {
    const changed = ['apps/android/android/app/src/main/java/app/textstack/mobile/ShellPlugin.java', 'apps/android/capacitor.config.ts']
    expect(nativeChanges(changed, files(same, same))).toHaveLength(2)
  })

  it('nativeChanges_NewPlugin_IsNative', () => {
    const head = { ...same, 'apps/android/package.json': pkg({ '@capacitor/app': 'catalog:', '@capacitor/camera': 'catalog:' }) }
    expect(nativeChanges(['apps/android/package.json'], files(same, head))).toEqual(['apps/android/package.json: @capacitor/camera'])
  })

  it('nativeChanges_PluginVersionInCatalog_IsNative', () => {
    const head = { ...same, 'pnpm-workspace.yaml': catalog('8.2.0') }
    expect(nativeChanges(['pnpm-workspace.yaml'], files(same, head))).toEqual(['pnpm-workspace.yaml: @capacitor/app 8.1.2 → 8.2.0'])
  })

  it('nativeChanges_OtherCatalogEntry_IsNotNative', () => {
    const head = { ...same, 'pnpm-workspace.yaml': catalog('8.1.2').replace('19.2.3', '19.2.4') }
    expect(nativeChanges(['pnpm-workspace.yaml'], files(same, head))).toEqual([])
  })

  it('nativeChanges_VersionNameOnly_IsNotNative_AnyOtherGradleChange_IsNative', () => {
    const gradle = (version, sdk = 24) => `android {\n    defaultConfig {\n        minSdkVersion ${sdk}\n        versionName "${version}"\n    }\n}\n`
    const path = 'apps/android/android/app/build.gradle'
    const base = { ...same, [path]: gradle('1.2.0') }
    expect(nativeChanges([path], files(base, { ...same, [path]: gradle('1.3.0') }))).toEqual([])
    expect(nativeChanges([path], files(base, { ...same, [path]: gradle('1.3.0', 26) }))).toEqual([path])
  })

  it('levelOf_NoLevelOrNoFile_IsZero', () => {
    expect(levelOf("Shell: { nativeLevel: 3 },")).toBe(3)
    expect(levelOf('{}')).toBe(0)
    expect(levelOf(null)).toBe(0)
  })
})
