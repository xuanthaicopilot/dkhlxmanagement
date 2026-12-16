import assert from 'node:assert/strict'
import test from 'node:test'
import {
  asMoney, buildPayment, cohortDates, instant, numberValue, quote, schedule, sumLedger
} from '../src/g5/model.ts'

test('VND: zero is different from unknown, negatives, fractions and scientific notation rejected',()=>{
  assert.equal(asMoney(null),'Chưa xác định')
  assert.equal(asMoney(0),'0 ₫')
  for(const n of ['1.5','1e3','-1','1,200','1000000000001','']) assert.throws(()=>numberValue(n))
  assert.equal(numberValue('1000000000000'),1_000_000_000_000)
})
test('Inclusive Vietnam attribution day, half-open cohort crosses month boundary',()=>{
  assert.equal(instant('2026-12-31'),'2026-12-30T17:00:00.000Z')
  assert.equal(instant('2026-12-31',true),'2026-12-31T17:00:00.000Z')
  assert.deepEqual(cohortDates(Date.parse('2026-12-31T16:59:59Z')),{from:'2026-12-01',to:'2027-01-01'})
})
test('Same payment operation and Vietnam stamp; no referral paid to partner',()=>{
  const op=crypto.randomUUID()
  const d=new FormData()
  for(const [k,v] of Object.entries({amount:'250000',paidAt:'2026-01-01T00:10',kind:'ReferralReceipt',recipient:'Partner',method:'Cash',reference:'QA'}))d.set(k,v)
  const p=buildPayment(d,1,null,op)
  assert.equal(p.operationId,op); assert.equal(p.recipient,'DKHLX')
  assert.equal(p.paidAt,'2025-12-31T17:10:00.000Z')
  assert.equal(sumLedger([p,{kind:'ReferralRefund', amount:150000},{kind:'ExamReceipt',amount:50000}],'Referral'),100000)
})
test('Agreement preserves null costs, own examination, locked referral and version',()=>{
  const d=new FormData()
  for(const [k,v] of Object.entries({procedure:'Lost',licenseClass:'B',quotedPrice:'1500000',medical:'Self',medicalCost:'150000',lookup:'on',revenueBasis:'Service'}))d.set(k,v)
  const result=quote(d,{service:'Cấp đổi GPLX',locked:true,referralAgreed:300000,version:'v1'})
  assert.equal(result.deal.medicalCost,null)
  assert.equal(result.deal.serviceCost,null)
  assert.equal(result.deal.useGeneralPrice,false)
  assert.equal(result.deal.procedure,'Lost')
  assert.equal(result.deal.lookup,true)
  assert.equal(result.referralAgreed,300000)
  assert.equal(result.version,'v1')
})
test('Schedule rejects totals not matching server adjusted amount or repeating dates',()=>{
  const d=new FormData()
  assert.deepEqual(schedule(d,1900000),[])
  d.append('dueOn','2026-01-01');d.append('amount','1000000')
  assert.throws(()=>schedule(d,1900000))
  d.append('dueOn','2026-01-01');d.append('amount','900000')
  assert.throws(()=>schedule(d,1900000))
  d.delete('dueOn');d.append('dueOn','2026-01-01');d.append('dueOn','2026-01-02')
  assert.equal(schedule(d,1900000).length,2)
})
