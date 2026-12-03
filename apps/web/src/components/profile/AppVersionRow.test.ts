import { describe, expect, it } from 'vitest'
import { versionLine } from './AppVersionRow'

describe('versionLine', () => {
  it('names the version, the build, the live update bundle and when it was built', () => {
    const line = versionLine({ version: '1.2.0', build: '187', builtAt: '2026-12-03T14:05:00.000Z', bundle: '1a2b3c4d5e6f' })
    expect(line).toMatch(/^1\.2\.0 \(187\) · bundle 1a2b3c4 · 3 Dec 2026, \d\d:\d\d$/)
  })

  it('says built in for the bundle of the APK, and leaves the time out when it is unknown', () => {
    expect(versionLine({ version: '1.2.0', build: '187', builtAt: 'nonsense', bundle: null })).toBe('1.2.0 (187) · built in')
  })
})
