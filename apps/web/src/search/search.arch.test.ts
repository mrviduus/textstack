import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * The search module (#1874) may become a separate library. So its folder imports no screen (`pages/`) and no
 * reading screen (`reader/`): the screens use the module, never the other way.
 */
const HERE = __dirname

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : []
  })
}

describe('the search module (#1874)', () => {
  it('imports no screen and no reading screen', () => {
    const offenders = sourceFiles(HERE).flatMap((file) =>
      // `from '…'`, `import '…'` and `import('…')`.
      [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)]
        .map((m) => m[1])
        .filter((spec) => /(^|\/)(pages|reader)(\/|$)/.test(spec))
        .map((spec) => `${relative(HERE, file)} → ${spec}`))
    expect(offenders).toEqual([])
  })
})
