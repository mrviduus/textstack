import { describe, expect, it } from 'vitest'
import { versionLine } from './AppVersionRow'

describe('versionLine', () => {
  it('names the version, the build and when it was built', () => {
    const line = versionLine({ version: '1.2.0', build: '187', builtAt: '2026-12-03T14:05:00.000Z' })
    expect(line).toMatch(/^1\.2\.0 \(187\) · 3 Dec 2026, \d\d:\d\d$/)
  })

  it('leaves the time out when the build time is unknown', () => {
    expect(versionLine({ version: '1.2.0', build: '187', builtAt: 'nonsense' })).toBe('1.2.0 (187)')
  })
})
