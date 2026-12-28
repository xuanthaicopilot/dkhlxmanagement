import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {webcrypto} from 'node:crypto'
import vm from 'node:vm'
const script=readFileSync(new URL('../../src/DKHLX.Web/wwwroot/dkhlx-pwa-sw.js',import.meta.url),'utf8')
const origin='https://manager.example.invalid'
function worker() {
  const handlers=new Map();let now=0
  class Clock extends Date {static now(){return now}}
  const self={location:{origin},addEventListener:(name,cb)=>handlers.set(name,cb),skipWaiting:async()=>{},clients:{claim:async()=>{}}}
  vm.runInNewContext(script,{self,URL,Date:Clock,Map,Array,File,Response,crypto:webcrypto,fetch:()=>{throw Error('Unexpected network call')},console})
  async function share(fields,{mode='navigate',url=origin+'/pwa/receive',method='POST',ctype='multipart/form-data; boundary=x'}={}){
    const form=new FormData();for(const [k,v] of fields)form.append(k,v)
    let result;handlers.get('fetch')({request:{url,method,mode,headers:{get:()=>ctype},formData:async()=>form},respondWith:p=>{result=p}})
    if(!result)return null
    const res=await result;assert.equal(res.status,303)
    return new URL(res.headers.get('location')).hash.split('/').at(-1)
  }
  function take(token,url=origin+'/'){
    let value;handlers.get('message')({data:{type:'dkhlx-share-take',token},source:{type:'window',url},ports:[{postMessage:r=>value=r}]});return value
  }
  return {share,take,advance:ms=>now+=ms}
}
const img=() => new File(['synthetic only'],'private-filename.jpg',{type:'image/jpeg'})
test('share worker does not intercept or cache other URLs/API requests',async()=>{
  const w=worker();assert.equal(await w.share([['text','QA']],{url:origin+'/api/contacts'}),null)
  assert.equal(await w.share([['text','QA']],{method:'GET'}),null)
  assert.equal(await w.share([['text','QA']],{url:'https://other.invalid/pwa/receive'}),null)
})
test('local text + two files, opaque token, no original filenames, one-use',async()=>{
  const w=worker();const token=await w.share([['text','Synthetic appointment'],['images',img()],['images',img()]])
  assert.match(token,/^[a-f0-9]{48}$/);assert(!token.includes('Synthetic'))
  const result=w.take(token);assert.equal(result.ok,true);assert.equal(result.data.text,'Synthetic appointment');assert.equal(result.data.files.length,2)
  assert.equal(result.data.files[0].name,'shared-1.jpg');assert.equal(w.take(token).ok,false)
})
test('wrong source cannot take, pending memory expires; invalid payload fails closed',async()=>{
  const w=worker();const key=await w.share([['text','QA']]);assert.equal(w.take(key,origin+'/Login'),undefined);assert.equal(w.take(key,'https://different.invalid/'),undefined)
  w.advance(300001);assert.equal(w.take(key).ok,false)
  assert.equal(await w.share([]),'invalid');assert.equal(await w.share([['text','QA']],{mode:'cors'}),'invalid')
  assert.equal(await w.share([['images',img()],['images',img()],['images',img()]]),'unsupported')
  assert.equal(await w.share([['images',new File(['x'],'foo.pdf',{type:'application/pdf'})]]),'unsupported')
  assert.equal(await w.share([['text','x'.repeat(8001)]]),'unsupported')
})
test('share with link only never retrieves it and carries no attachment URL',async()=>{
  const w=worker();const key=await w.share([['url','https://sensitive.invalid/abc']]);const data=w.take(key).data
  assert.equal(data.linkOnly,true);assert.equal(data.text,'');assert.equal(data.files.length,0);assert(!JSON.stringify(data).includes('https://'))
})
test('manifest share target and worker version are same-origin; no offline caching storage',()=>{
  const m=JSON.parse(readFileSync(new URL('../../src/DKHLX.Web/wwwroot/pwa/manifest.json',import.meta.url),'utf8').replace(/^\uFEFF/,''))
  assert.equal(m.scope,'/');assert.equal(m.share_target.action,'/pwa/receive');assert.equal(m.share_target.method,'POST')
  assert.equal(m.share_target.enctype,'multipart/form-data');assert(!/caches\.|indexedDB\.|localStorage|fetch\(event\.request/.test(script))
})

test('text only form accepts nameless zero-byte file placeholder',async()=>{
  const w=worker();const key=await w.share([['text','Synthetic text only'],['images',new File([], '', {type:'application/octet-stream'})]])
  assert.match(key,/^[a-f0-9]{48}$/)
  const result=w.take(key);assert.equal(result.data.text,'Synthetic text only');assert.equal(result.data.files.length,0)
})