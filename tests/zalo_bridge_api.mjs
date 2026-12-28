/** Test only localhost, fresh synthetic database. */
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=process.argv[2]||'http://127.0.0.1:5199'
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
const password=process.env.DKHLX_QA_PASSWORD
assert(password,'Set synthetic QA password only')
class Client {
 cookies=new Map(); csrf=''
 async request(path,method='GET',body,expect=200,csrf=true){
  const h={Accept:'application/json',Cookie:[...this.cookies].map(([k,v])=>k+'='+v).join('; ')}
  if(csrf&&this.csrf&&method!=='GET')h['X-CSRF-TOKEN']=this.csrf
  let b=body
  if(body instanceof URLSearchParams)h['Content-Type']='application/x-www-form-urlencoded'
  else if(body!==undefined){h['Content-Type']='application/json';b=JSON.stringify(body)}
  let r=await fetch(base+path,{method,headers:h,body:b,redirect:'manual'})
  for(const c of r.headers.getSetCookie()){const first=c.split(';')[0],at=first.indexOf('=');this.cookies.set(first.slice(0,at),first.slice(at+1))}
  assert.equal(r.status,expect,method+' '+path+' status '+r.status+' body '+(r.status!==expect?(await r.text()).slice(0,300):''))
  const text=await r.text()
  if(!text)return null
  try{return JSON.parse(text)}catch{return text}
 }
 async login(name){
  const page=await this.request('/Login')
  const token=page.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/)?.[1];assert(token)
  await this.request('/Login','POST',new URLSearchParams({Username:name,Password:password,__RequestVerificationToken:token}),302)
  const root=await this.request('/');this.csrf=root.match(/data-csrf="([^"]+)"/)?.[1];assert(this.csrf)
  return await this.request('/api/me')
 }
 api(p){return this.request('/api'+p)}
 post(p,b,expected=200,csrf=true){return this.request('/api'+p,'POST',b,expected,csrf)}
}
let count=0;const pass=s=>console.log('PASS '+(++count)+' '+s)
const a=new Client(),b=new Client(),c=new Client(),fin=new Client(),anon=new Client()
assert.equal((await a.login('admin')).role,'Admin')
await anon.request('/api/activities','POST',{},401)
const fallback=await anon.request('/pwa/receive','POST',{text:'synthetic fallback'},409)
assert(typeof fallback==='string')
assert((await anon.request('/pwa/manifest.json')).share_target.action==='/pwa/receive')
pass('anonymous API denied; share fallback rejects; manifest available')
if(process.env.DKHLX_QA_PILOT==='1'){
  assert.equal((await a.api('/meta')).zaloBridgeWriteEnabled,false)
  const l=await a.post('/leads',{name:'SYNTHETIC PILOT',phone:'0900004561',service:'A1',source:'QA'})
  const job={leadId:l.id,enrollmentId:null,title:'Synthetic pilot blocked',kind:'Other',notes:'Test only',dueAt:null}
  await a.post('/activities',{...job,zaloOperationId:randomUUID(),zaloContactId:l.contactId},400)
  assert((await a.post('/activities',job)).id>0)
  pass('pilot blocks Bridge writes at server; ordinary work remains available')
  process.exit(0)
}
assert.equal((await a.api('/meta')).zaloBridgeWriteEnabled,true)
const ua=await a.post('/admin/users',{username:'zalo-qa-a',displayName:'Synthetic Advisor A',password,role:'Advisor'})
const ub=await a.post('/admin/users',{username:'zalo-qa-b',displayName:'Synthetic Advisor B',password,role:'Advisor'})
await a.post('/admin/users',{username:'zalo-qa-f',displayName:'Synthetic Finance',password,role:'Finance'})
await b.login('zalo-qa-a');await c.login('zalo-qa-b');await fin.login('zalo-qa-f')
const l=await a.post('/leads',{name:'SYNTHETIC ZALO A',phone:'0900004551',service:'A1',source:'QA',ownerId:ua.id})
const other=await a.post('/leads',{name:'SYNTHETIC ZALO B',phone:'0900004552',service:'A1',source:'QA',ownerId:ub.id})
const op=randomUUID(), due='2027-01-04T08:00:00Z'
const payload={leadId:l.id,enrollmentId:null,title:'Synthetic Zalo appointment',kind:'Appointment',notes:'Test-only appointment',dueAt:due,zaloOperationId:op,zaloContactId:l.contactId}
await b.post('/activities',payload,400,false)
await c.post('/activities',payload,400)
await fin.post('/activities',payload,400)
await a.post('/activities',{...payload,zaloContactId:other.contactId},400)
await b.post('/activities',{...payload,notes:'synthetic full identity 000000000001'},400)
await b.post('/activities',{...payload,zaloOperationId:null},400)
pass('CSRF, Advisor scope, Finance role, exact contact and CCCD note guard')
const made=await Promise.all(Array.from({length:5},()=>b.post('/activities',payload)))
assert.equal(new Set(made.map(x=>x.id)).size,1);assert.equal(made.filter(x=>!x.duplicate).length,1)
pass('five concurrent identical operations create one activity')
const existing=await b.post('/activities',{...payload,zaloOperationId:randomUUID()})
assert.equal(existing.id,made[0].id);assert.equal(existing.duplicate,true)
await b.post('/activities',{...payload,notes:'different'},400)
pass('same slot reused; same operation with different payload rejected')
const work={...payload,title:'Synthetic payment verification',kind:'Other',notes:'Reported 200000 VND; not verified',dueAt:null,zaloOperationId:randomUUID()}
const pending=await b.post('/activities',work)
assert.equal((await b.post('/activities',work)).id,pending.id)
const list=await b.api('/activities')
assert.equal(list.filter(x=>x.id===pending.id).length,1)
assert(list.find(x=>x.id===pending.id).kind==='Other')
assert.equal((await c.api('/activities')).some(x=>x.id===pending.id),false)
const finData=await a.api('/finance')
assert.equal(finData.rows.length,0)
pass('payment verification remains work only; Advisor scope and no financial rows')
console.log('PASS '+count+' Zalo backend groups on synthetic database')
