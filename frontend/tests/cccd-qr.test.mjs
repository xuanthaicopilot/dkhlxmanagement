import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseCccdQr} from '../src/g2/cccdQr.ts'
test('legacy CCCD QR retains only ID and name, including Vietnamese diacritics',()=>{
 const out=parseCccdQr('000000000177|000000000|NGUYỄN VĂN QA|01012000|Nam|SYNTHETIC ADDRESS|01012024')
 assert.deepEqual(out,{cccd:'000000000177',name:'NGUYỄN VĂN QA'})
 assert.deepEqual(Object.keys(out).sort(),['cccd','name'])
})
test('empty legacy previous ID and newer name-first shape are accepted as suggestions',()=>{
 assert.deepEqual(parseCccdQr('000000000177||QA EXAMPLE|01/01/2000|Nam'),{cccd:'000000000177',name:'QA EXAMPLE'})
 assert.deepEqual(parseCccdQr('000000000178|QA TEST|2000-01-01|Nam|QA'),{cccd:'000000000178',name:'QA TEST'})
})
test('reject unrelated URLs, malformed payloads, controls, non-12-digit or unstructured IDs',()=>{
 for(const raw of ['https://example.invalid/000000000177','000000000177','00000000017|QA EXAMPLE|01012000|Nam','000000000177|<script>|01012000|Nam','000000000177|QA EXAMPLE|not-a-date|Nam','000000000177|QA EXAMPLE\n|01012000|Nam','000000000177|QA EXAMPLE|01012000|x'.repeat(40)])
  assert.equal(parseCccdQr(raw),null,raw.slice(0,45))
})
