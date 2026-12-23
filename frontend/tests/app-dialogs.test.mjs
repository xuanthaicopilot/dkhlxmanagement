import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const globals = new Set(['window', 'globalThis', 'self'])
const prompts = new Set(['alert', 'confirm', 'prompt'])
const roots = [
  'frontend/src',
  'src/DKHLX.Web/Pages',
  'src/DKHLX.Web/wwwroot/js',
]
function enumerate(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? enumerate(path) : /\.(?:js|tsx?|cshtml)$/.test(path) ? [path] : []
  })
}
function isGlobal(node) {
  return ts.isIdentifier(node) && globals.has(node.text)
}
function violations(file, code) {
  const src = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true)
  const found = []
  const check = (n) => {
    let native
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && prompts.has(n.expression.text)) {
      native = n.expression.text
    } else if (ts.isPropertyAccessExpression(n) && isGlobal(n.expression) && prompts.has(n.name.text)) {
      native = n.name.text
    } else if (ts.isElementAccessExpression(n) && isGlobal(n.expression) && n.argumentExpression &&
               ts.isStringLiteral(n.argumentExpression) && prompts.has(n.argumentExpression.text)) {
      native = n.argumentExpression.text
    }
    if (native) {
      const { line } = src.getLineAndCharacterOfPosition(n.getStart())
      found.push(`${relative(repo, file)}:${line + 1} uses ${native}`)
    }
    ts.forEachChild(n, check)
  }
  check(src)
  return found
}

test('App-owned React/Razor scripts do not use browser alert, confirm, or prompt', () => {
  const findings = roots.flatMap((root) =>
    enumerate(resolve(repo, root)).flatMap((file) => {
      const text = readFileSync(file, 'utf8')
      if (!file.endsWith('.cshtml')) return violations(file, text)
      return [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].flatMap(
        (body) => violations(file + '.js', body[1]),
      )
    }),
  )
  assert.deepEqual(findings, [], findings.join('\n'))
})

test('Guard detects native popup forms and ignores copy, comments and in-app modal API', () => {
  assert.equal(violations('sample.js', `confirm('x'); window.alert('x'); globalThis['prompt']('x');`).length, 3)
  assert.equal(violations('sample.js', `// confirm('x')\nconst copy = 'alert()'; uiConfirm('x'); el.showModal();`).length, 0)
})
