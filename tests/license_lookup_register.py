"""Synthetic only. Run against isolated loopback test data, never production."""
import os,sys,uuid,base64,io,zipfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import smoke_api as api
api.BASE=sys.argv[1]
assert api.BASE.startswith('http://127.0.0.1:'),'loopback only'
pwd=os.environ['DKHLX_QA_PASSWORD']
fixture=(Path(__file__).parent/'fixtures/lookup-synthetic.jpg').read_bytes()
photo=base64.b64encode(fixture).decode()
backfixture=(Path(__file__).parent/"fixtures/lookup-synthetic-back.jpg").read_bytes()
backphoto=base64.b64encode(backfixture).decode()
a=api.Client();assert a.login('admin',pwd)['role']=='Admin'
anon=api.Client();anon.get('/license-lookups',expected=401)
users={}
for name,role in [('lookup-qa-a','Advisor'),('lookup-qa-b','Advisor'),('lookup-qa-fin','Finance')]:
 users[name]=a.post('/admin/users',{'username':name,'displayName':name,'password':pwd,'role':role})['id']
b=api.Client();b.login('lookup-qa-a',pwd)
c=api.Client();c.login('lookup-qa-b',pwd)
fin=api.Client();fin.login('lookup-qa-fin',pwd);fin.get('/license-lookups',expected=403)
contact=a.post('/leads',{'name':'SYNTHETIC LOOKUP A','phone':'0900004421','service':'Tra cứu GPLX','source':'QA','ownerId':users['lookup-qa-a']})['contactId']
other=a.post('/leads',{'name':'SYNTHETIC LOOKUP B','phone':'0900004422','service':'Tra cứu GPLX','source':'QA','ownerId':users['lookup-qa-b']})['contactId']
same=a.post('/leads',{'contactId':contact,'service':'A1','source':'QA','ownerId':users['lookup-qa-b']})
base={'contactId':contact,'cccd':'000000000001','scope':'Toàn bộ GPLX','confirmed':True,'consent':True,'customerFee':200000,'partnerFee':70000,'refundIfNotFound':True}
def get(row):return a.get('/license-lookups/'+str(row))
def mutation(row,action,body,expected=200):
 return a.post('/license-lookups/'+str(row)+'/'+action,{'version':get(row)['version'],**body},expected=expected)
b.post('/license-lookups',{**base,'confirmed':False},expected=400)
b.post('/license-lookups',{**base,'consent':False},expected=400)
b.post('/license-lookups',base,csrf=False,expected=400)
b.post('/license-lookups',{**base,'cccd':'123'},expected=400)
api.check('authentication, CSRF, confirmed 12-digit identity and consent required')
ocr=b.post('/license-lookups/ocr',{'image':photo})
assert ocr['available'] and '000000000001' in ocr['candidates'],ocr
assert ocr.get('suggestedName')=='QA EXAMPLE',ocr
b.post('/license-lookups/ocr',{'image':'bm90IGFuIGltYWdl'},expected=400)
api.check('local Tesseract recognizes synthetic identifier and invalid image blocked')
# Each concurrent request uses the same authenticated session; exact unique identity.
with ThreadPoolExecutor(max_workers=5) as pool:
 out=list(pool.map(lambda _:b.post('/license-lookups',base),range(5)))
ids={x['id'] for x in out};assert len(ids)==1 and sum(not x['duplicate'] for x in out)==1
row=ids.pop()
assert b.get('/license-lookups')['total']==1
assert b.post('/license-lookups',{**base,'scope':'Xe máy'})['id']==row
assert b.get('/license-lookups/'+str(row))['partnerFee'] is None
assert get(row)['partnerFee'] is None
c.post('/license-lookups',base,expected=409)
c.post('/license-lookups',{**base,'contactId':other},expected=409)
c.get('/license-lookups/'+str(row),expected=404)
c.get('/license-lookups')['total']==0
assert a.get('/license-lookups')['total']==1
api.check('5 concurrent creates reserve one request; all-scope overlap, cross-contact duplicate and CTV isolation')
batch={'operationId':str(uuid.uuid4()),'ids':[row],'partner':'QA PARTNER'}
a.post('/license-lookups/batches',batch,expected=409)
r=get(row);v=r['version']
u=b.post('/license-lookups/'+str(row)+'/documents',{'version':v,'kind':'Front','image':photo})
assert u['state']=='Draft'
b.post('/license-lookups/'+str(row)+'/documents',{'version':v,'kind':'Back','image':photo},expected=409)
b.post('/license-lookups/'+str(row)+'/documents',{'version':u['version'],'kind':'Back','image':photo},expected=400)
u=b.post('/license-lookups/'+str(row)+'/documents',{'version':u['version'],'kind':'Back','image':backphoto})
assert u['state']=='Ready'
d=get(row);assert len(d['docs'])==2 and 'cccd' not in d and 'fingerprint' not in d
doc=d['docs'][0]['id']
assert b.get('/license-lookups/'+str(row)+'/documents/'+str(doc),raw=True)==backfixture
c.get('/license-lookups/'+str(row)+'/documents/'+str(doc),expected=404)
anon.get('/license-lookups/'+str(row)+'/documents/'+str(doc),expected=401)
api.check('two images required, stale version rejected, authorized download exact; no raw ID in detail')
b.post('/license-lookups/batches',batch,expected=403)
a.post('/license-lookups/batches',batch,expected=400)
fee={'customerFee':200000,'partnerFee':70000,'customerReceived':200000,'customerRefunded':0,'partnerPaid':0,'refundIfNotFound':True}
mutation(row,'finance',fee)
b.post('/license-lookups/'+str(row)+'/finance',{'version':get(row)['version'],**fee},expected=403)
cancelled=a.post('/license-lookups/batches',batch)['id']
a.post('/license-lookups/batches/'+str(cancelled)+'/cancel',{})
assert get(row)['state']=='Ready' and not get(row)['batchId']
assert a.post('/license-lookups/batches/'+str(cancelled)+'/cancel',{})['duplicate']
a.post('/license-lookups/batches/'+str(cancelled)+'/sent',{},expected=400)
assert a.get('/license-lookups/batches')[0]['count']==1
batch['operationId']=str(uuid.uuid4())
first=a.post('/license-lookups/batches',batch);again=a.post('/license-lookups/batches',batch)
assert first['id']==again['id'] and again['duplicate']
bid=first['id']
a.post('/license-lookups/batches',{**batch,'operationId':str(uuid.uuid4())},expected=409)
# Simulate a dropped response after export. Another admin cannot redownload, cancel or requeue.
path='/license-lookups/batches/'+str(bid)
a.post(path+'/sent',{'evidence':'SYNTHETIC not sent'},expected=400)
a.get(path+'/download',expected=405)
a.post(path+'/download',{},csrf=False,expected=400)
archive=a.post(path+'/download',{},raw=True)
with zipfile.ZipFile(io.BytesIO(archive)) as z:
 assert set(z.namelist())=={f'TC-{row:06}-Front.jpg',f'TC-{row:06}-Back.jpg'}
 assert z.read(f'TC-{row:06}-Front.jpg')==fixture and z.read(f'TC-{row:06}-Back.jpg')==backfixture
assert get(row)['state']=='Exported'
admin2_id=a.post('/admin/users',{'username':'lookup-qa-a2','displayName':'SYNTHETIC ADMIN 2','password':pwd,'role':'Admin'})['id']
admin2=api.Client();admin2.login('lookup-qa-a2',pwd)
admin2.post(path+'/download',{},expected=400)
admin2.post(path+'/cancel',{},expected=400)
admin2.post('/license-lookups/batches',{**batch,'operationId':str(uuid.uuid4())},expected=409)
admin2.post(path+'/not-received',{'evidence':''},expected=400)
admin2.post(path+'/not-received',{'evidence':'SYNTHETIC partner checked LO-TC code and did not receive'})
assert get(row)['state']=='Prepared'
admin2.post(path+'/cancel',{},expected=400)
archive2=admin2.post(path+'/download',{},raw=True)
with zipfile.ZipFile(io.BytesIO(archive2)) as z:
 assert set(z.namelist())=={f'TC-{row:06}-Front.jpg',f'TC-{row:06}-Back.jpg'}
assert get(row)['state']=='Exported'
admin2.post(path+'/sent',{'evidence':''},expected=400)
a.post(path+'/sent',{'evidence':'SYNTHETIC same code acknowledged'})
assert a.post(path+'/sent',{})['duplicate']
assert get(row)['state']=='Sent'
a.post(path+'/cancel',{},expected=400)
a.post(path+'/not-received',{'evidence':'SYNTHETIC false'},expected=400)
a.post(path+'/download',{},expected=400)
batch_info=next(b for b in a.get('/license-lookups/batches') if b['id']==bid)
assert batch_info['exportCount']==2 and batch_info['receipt']=='SYNTHETIC same code acknowledged' and not batch_info['awaitingConfirmation']
api.check('uncertain export locked across admins, partner-confirmed reopen same code, encrypted receipt, confirmed sent cannot repeat')
mutation(row,'documents',{'kind':'Back','image':photo},400)
api.check('batch reservation idempotent; ZIP only unsent; sent cannot requeue or replace identity images')
mutation(row,'result',{'kind':'NotFound','result':'SYNTHETIC RESULT no record'})
mutation(row,'result',{'kind':'Found','result':'Cannot replace silently'},400)
assert get(row)['result']=='SYNTHETIC RESULT no record'
mutation(row,'complete',{},400)
mutation(row,'finance',{**fee,'customerRefunded':200001},400)
mutation(row,'finance',{**fee,'customerRefunded':200000,'partnerPaid':70000})
mutation(row,'finance',{**fee,'customerRefunded':200000,'partnerPaid':70000})
mutation(row,'complete',{})
assert get(row)['state']=='Completed'
assert a.get('/license-lookups/batches')[0]['returned']==1
api.check('result history held, refund ceiling and reconciliation; repeat absolute amounts never add twice')
assert b.post('/license-lookups',base)['id']==row
b.post('/license-lookups',{**base,'retryId':row,'retryReason':'new evidence'},expected=400)
repeat=a.post('/license-lookups',{**base,'retryId':row,'retryReason':'SYNTHETIC new evidence'})
assert repeat['id']!=row and get(repeat['id'])['previousId']==row
a.post('/license-lookups',{**base,'retryId':row,'retryReason':'repeat operation'},expected=400)
assert get(row)['state']=='Completed'
assert a.get('/license-lookups')['total']==2
a.post('/license-lookups',{**base,'cccd':'000000000009'},expected=409)
api.check('only admin can explicitly retry completed lookup, keeps old result; repeat request does not duplicate')
template=next(x['id'] for x in a.get('/templates') if x['active'] and x['service']=='Tra cứu GPLX')
a.post('/enrollments',{'contactId':other,'templateId':template,'tuitionAgreed':200000})
assert c.get('/license-lookups/legacy-check?contactId='+str(other))['count']==1
legacy={**base,'contactId':other,'cccd':'000000000002'}
c.post('/license-lookups',legacy,expected=400)
new=c.post('/license-lookups',{**legacy,'legacyReviewed':True})
assert not new['duplicate']
a.post('/license-lookups/'+str(new['id'])+'/cancel-draft',{'version':get(new['id'])['version'],'reason':'SYNTHETIC typo'})
assert get(new['id'])['state']=='Cancelled'
corrected=a.post('/license-lookups',{**legacy,'legacyReviewed':True,'cccd':'000000000003'})
assert not corrected['duplicate'] and corrected['id']!=new['id']
api.check('historical lookup enrollment warns, confirmation required; no automatic rewrite')
print('PASS synthetic lookup flow',flush=True)
