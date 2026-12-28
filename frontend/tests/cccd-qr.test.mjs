import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseCccdQr,combineQrResults,enlargeQr2x,scanSharedCccd} from '../src/g2/cccdQr.ts'
test('seven-field QR yields all displayed fields with normalized dates',()=>{
 const out=parseCccdQr('000000000177|000000000|NGUYỄN VĂN QA|01012000|Nam|ĐỊA CHỈ GIẢ LẬP|02032024')
 assert.deepEqual(out,{cccd:'000000000177',oldId:'000000000',name:'NGUYỄN VĂN QA',birthDate:'01/01/2000',gender:'Nam',address:'ĐỊA CHỈ GIẢ LẬP',issueDate:'02/03/2024'})
})
test('empty old ID, name-first, missing fields and invalid optional data',()=>{
 const a=parseCccdQr('000000000177||QA EXAMPLE|01/01/2000|Nữ')
 assert.deepEqual(a,{cccd:'000000000177',oldId:'',name:'QA EXAMPLE',birthDate:'01/01/2000',gender:'Nữ',address:'',issueDate:''})
 const b=parseCccdQr('000000000178|QA TEST|2000-01-01|Nam|QA|31022024')
 assert.equal(b.issueDate,'');assert.equal(b.name,'QA TEST')
})
test('reject unrelated URLs, invalid dates, malformed payloads, controls and unstructured IDs',()=>{
 for(const raw of ['https://example.invalid/000000000177','000000000177','00000000017|QA EXAMPLE|01012000|Nam','000000000177|<script>|01012000|Nam','000000000177|QA EXAMPLE|not-a-date|Nam','000000000177|QA EXAMPLE|31022000|Nam','000000000177|QA EXAMPLE\n|01012000|Nam','000000000177|QA EXAMPLE|01012000|x'.repeat(40)])
  assert.equal(parseCccdQr(raw),null,raw.slice(0,45))
})
test('same QR on two sides combines without inventing information and detects conflicting fields',()=>{
 const a=parseCccdQr('000000000177||QA EXAMPLE|01/01/2000|Nam')
 const b=parseCccdQr('000000000177|000000000|QA EXAMPLE|01012000|Nam|QA ADDRESS|02032024')
 assert.equal(combineQrResults([a,b]).conflict,false)
 assert.deepEqual(combineQrResults([a,b]).rows,[b])
 assert.equal(combineQrResults([b,{...b,issueDate:'03/03/2024'}]).conflict,true)
})

test('bounded QR bicubic enlargement preserves flat pixels and dimensions',()=>{
 const previous=globalThis.ImageData
 globalThis.ImageData=class {constructor(data,width,height){Object.assign(this,{data,width,height})}}
 try{
   const flat=new Uint8ClampedArray([31,77,220,255,31,77,220,255,31,77,220,255,31,77,220,255])
   const result=enlargeQr2x(flat,2,2)
   assert.equal(result.width,4);assert.equal(result.height,4)
   assert.deepEqual([...result.data],Array.from({length:16},()=>[31,77,220,255]).flat())
   const edge=enlargeQr2x(new Uint8ClampedArray([0,0,0,255,255,255,255,255]),2,1)
   assert.equal(edge.data[0],0);assert.equal(edge.data[12],255)
   assert.ok(edge.data[4]>0&&edge.data[4]<edge.data[8]&&edge.data[8]<255)
 }finally {globalThis.ImageData=previous}
})

test('share scan identifies one valid QR and exact source side',async()=>{
 const a=parseCccdQr('000000000177||QA EXAMPLE|01012000|Nam');const files=[new File(['back'],'back.jpg'),new File(['front'],'front.jpg')];
 const r=await scanSharedCccd(files,async f=>f.name==='front.jpg'?[a]:[]);assert.equal(r.frontIndex,1);assert.equal(r.identity.cccd,a.cccd);assert.equal(r.conflict,false);assert.equal(r.byFile.length,2);
})
test('share scan detects different identities, conflicting fields and does not guess image side',async()=>{
 const a=parseCccdQr('000000000177||QA EXAMPLE|01012000|Nam');const b={...a,cccd:'000000000178'};const files=[new File(['a'],'a.jpg'),new File(['b'],'b.jpg')];
 for(const other of [b,{...a,birthDate:'02/01/2000'}]){const r=await scanSharedCccd(files,async f=>f.name==='a.jpg'?[a]:[other]);assert.equal(r.conflict,true);assert.equal(r.identity,undefined);assert.equal(r.frontIndex,undefined)}
 const same=await scanSharedCccd(files,async()=>[a]);assert.equal(same.conflict,false);assert.equal(same.frontIndex,undefined);
})
test('share scan cancels stale drafts and handles bad images without inventing data',async()=>{
 const files=[new File(['x'],'a.jpg'),new File(['y'],'b.jpg')];let cancelled=false,count=0;
 const stale=await scanSharedCccd(files,async()=>{count++;cancelled=true;return []},()=>cancelled);assert.equal(stale,null);assert.equal(count,1);
 const failed=await scanSharedCccd(files,async()=>{throw Error('invalid image')});assert.equal(failed.failed,2);assert.equal(failed.identity,undefined);assert.equal(failed.conflict,false);
})
