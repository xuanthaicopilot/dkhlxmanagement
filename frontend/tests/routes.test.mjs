import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const js = (name) => read(`src/DKHLX.Web/wwwroot/js/${name}.js`)
const inventory = read('docs/REACT-ROUTES.md')
  .split('\n')
  .filter((line) => /^\|[a-z]/.test(line))
  .map((line) => line.split('|').slice(1))
const app = js('app')
test('38 shell routes and unchanged child hashes', () => {
  const menu = app.split('const navigationGroups = [')[1].split('];')[0]
  assert.equal(inventory.length, 38)
  assert.deepEqual(
    inventory.map((x) => x[0]),
    Array.from(menu.matchAll(/'([a-z-]+)'/g), (m) => m[1]),
  )
  assert.deepEqual(
    inventory.filter((x) => x[5] === 'R+').map((x) => x[0]),
    ['leads'],
  )
  const details = js('records').split('const details={')[1].split('};')[0]
  const deep = Array.from(details.matchAll(/(?:^|[,\s])'?([a-z-]+)'?:/g), (m) => m[1])
  assert.deepEqual(
    inventory
      .filter((x) => x[1] === '*')
      .map((x) => x[0])
      .sort(),
    deep.sort(),
  )
})
test('32 static menu role sets plus six V3 server-gated modules', () => {
  const roles = { Admin: 'A', Advisor: 'T', Coordinator: 'Đ', Finance: 'F', Student: 'H', Partner: 'P' }
  const sources = ['app', 'training', 'live', 'guide', 'bug-reports', 'office'].map(js).join('\n')
  const entries = new Map(
    [...sources.matchAll(/\['([a-z-]+)',\s*'[^']+',\s*'[^']+',\s*\[([A-Za-z',\s]+)\]\]/g)].map(
      ([, key, raw]) => [
        key,
        raw
          .replace(/['\s]/g, '')
          .split(',')
          .map((role) => roles[role])
          .sort(),
      ],
    ),
  )
  const modules = new Map(
    [...js('v3').matchAll(/add\('(\w+)', '([a-z-]+)'/g)].map(([, module, key]) => [key, module]),
  )
  assert.equal(modules.size, 6)
  for (const [key, , , menu, flag] of inventory) {
    if (flag.startsWith('V3:')) assert.equal(`V3:${modules.get(key)}`, flag)
    else assert.deepEqual(entries.get(key), Array.from(menu).sort(), key)
  }
})

test('workspace registry has every menu key exactly once plus Student check-in only', () => {
  const table = js('lead-pilot').split('const reactDomains = {')[1].split('};')[0]
  const map = Array.from(table.matchAll(/g([2-6]): \[([^\]]+)\]/g), ([, wave, row]) =>
    Array.from(row.matchAll(/'([a-z-]+)'/g), ([, key]) => [key, wave]),
  ).flat()
  assert.equal(map.length, 39)
  assert.equal(new Set(map.map(([key]) => key)).size, map.length)
  for (const [key, , wave] of inventory) {
    assert.equal(map.find(([name]) => key === name)?.[1], wave.at(-1), key)
  }
  assert.equal(map.find(([name]) => name === 'check-in')?.[1], '6')
})

test('role-filtered menu remains authoritative in default React mode', async () => {
  const {runInNewContext} = await import('node:vm')
  const url = {search:''}
  const me = {role:'Student'}
  const runtime = runInNewContext(js('lead-pilot') + '\ncreateLeadPilot()', {
    URLSearchParams, location:url, me,
    menu:[['portal','','',['Student','Partner']],['finance','','',['Finance','Admin']]],
  })
  assert.equal(runtime.enabled('portal'), true)
  url.search = '?ui=react'
  assert.equal(runtime.enabled('portal'), true)
  assert.equal(runtime.enabled('check-in'), true)
  assert.equal(runtime.enabled('finance'), false)
  me.role='Partner'
  assert.equal(runtime.enabled('check-in'), false)
  me.role='Finance'
  assert.equal(runtime.enabled('finance'), true)
  assert.equal(runtime.enabled('gia-doi-soat'), false)
  assert.equal(runtime.enabled('portal'), false)
  assert.equal(runtime.enabled('constructor'), false)
  url.search='?ui=razor'
  assert.equal(runtime.enabled('finance'), false)
})

test('login return only persists valid ordinary routes, never the check-in token', async () => {
  const {runInNewContext} = await import('node:vm')
  const storage = new Map()
  const form = {}
  function run(hash, search='?ReturnUrl=%2F%3Fui%3Dreact') {
    runInNewContext(js('login-route'), {
      URLSearchParams,
      location:{search,hash},
      document:{querySelector: () => form},
      sessionStorage:{setItem: (k,v) => storage.set(k,v),removeItem: k => storage.delete(k)},
    })
  }
  run('#/finance/13','')
  assert.equal(storage.has('dkhlx.returnUi'),false)
  assert.equal(storage.get('dkhlx.returnRoute'),'#/finance/13')
  run('#/finance/13','?ReturnUrl=%2F%3Fui%3Drazor')
  assert.equal(storage.get('dkhlx.returnUi'),'razor')
  run('#/finance/13')
  assert.equal(storage.get('dkhlx.returnUi'), 'react')
  assert.equal(storage.get('dkhlx.returnRoute'), '#/finance/13')
  run('#/check-in/' + 'x'.repeat(40))
  assert.equal(storage.has('dkhlx.returnRoute'), false)
  assert.deepEqual([...storage.values()], ['react'])
  assert.equal(new URL(form.action,'http://localhost').pathname, '/Login')
  run('#/contacts/13?phone=example')
  assert.equal(storage.size, 0)
})
