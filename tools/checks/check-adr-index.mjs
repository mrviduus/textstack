#!/usr/bin/env node
// Every ADR is in the index and has a status line (#1327).
// The index is docs/architecture/adr/README.md: it must link each ADR file in the folder.
// A status line is "## Status", "**Status**:", "**Status:**" or "> **Status:", in the first 10 lines.
// Run by hand: node tools/checks/check-adr-index.mjs
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'docs/architecture/adr'
const index = readFileSync(join(DIR, 'README.md'), 'utf8')
const adrs = readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== 'README.md')
const STATUS = /^(#+ *Status\b|(> *)?\*\*Status(\*\*)?:)/m
const errors = []

for (const f of adrs) {
  if (!index.includes(`](${f})`)) errors.push(`${f}: not linked from ${DIR}/README.md`)
  const head = readFileSync(join(DIR, f), 'utf8').split('\n').slice(0, 10).join('\n')
  if (!STATUS.test(head)) errors.push(`${f}: no status line in the first 10 lines`)
}

if (errors.length) {
  console.error(`ADR index check failed (${errors.length}):\n${errors.join('\n')}`)
  process.exit(1)
}
console.log(`adr index ok: ${adrs.length} ADRs`)
