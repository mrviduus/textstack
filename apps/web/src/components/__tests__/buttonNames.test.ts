import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'

// #1949: a screen reader reads a button by its name. A button that shows only an icon needs
// aria-label (or aria-labelledby, or title). A button with text has its name already.
const SRC = resolve(__dirname, '../..')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : files(path)
    return e.name.endsWith('.tsx') ? [path] : []
  })
}

// True when the children show text: plain text, or an expression that is not only JSX (t('…'), a variable).
function hasText(el: ts.JsxElement): boolean {
  let found = false
  const visit = (n: ts.Node) => {
    if (found) return
    if (ts.isJsxText(n) && n.text.trim()) found = true
    else if (ts.isJsxExpression(n) && n.expression) {
      const s = n.expression.getText().replace(/<[^>]*>/g, '')
      if (!n.expression.getText().includes('<') || /\bt\(|["'`]|\{[\w.]+\}/.test(s)) found = true
      else ts.forEachChild(n.expression, visit)
    } else if (!ts.isJsxSelfClosingElement(n)) ts.forEachChild(n, visit)
  }
  el.children.forEach(visit)
  return found
}

describe('buttons', () => {
  it('every button has an accessible name', () => {
    const unnamed: string[] = []
    for (const file of files(SRC)) {
      const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (n: ts.Node) => {
        const el = ts.isJsxElement(n) ? n : null
        const open = el ? el.openingElement : ts.isJsxSelfClosingElement(n) ? n : null
        if (open && open.tagName.getText() === 'button') {
          const named = open.attributes.properties.some(
            (p) => ts.isJsxSpreadAttribute(p) || /^(aria-label|aria-labelledby|title)$/.test(p.name.getText()),
          )
          if (!named && !(el && hasText(el))) {
            unnamed.push(`${relative(SRC, file)}:${src.getLineAndCharacterOfPosition(open.getStart()).line + 1}`)
          }
        }
        ts.forEachChild(n, visit)
      }
      visit(src)
    }
    expect(unnamed).toEqual([])
  })
})
