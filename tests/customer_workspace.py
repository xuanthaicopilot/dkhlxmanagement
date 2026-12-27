import smoke_api as api, os, urllib.parse
import sys
api.BASE=sys.argv[1];pwd=os.environ['DKHLX_QA_PASSWORD']
assert api.BASE.startswith('http://127.0.0.1:'), 'loopback QA only'
a=api.Client();a.login('admin',pwd)
ids={}
for name in ('qa_a','qa_b'):
 ids[name]=a.post('/admin/users',{'username':name,'displayName':name,'password':pwd,'role':'Advisor'})['id']
a1=api.Client();a1.login('qa_a',pwd)
a2=api.Client();a2.login('qa_b',pwd)
l1=a.post('/leads',{'name':'Nguy\u1ec5n V\u0103n Quang','phone':'0901234567','service':'A1','source':'Website','ownerId':ids['qa_a']})
cid=l1['contactId']
l2=a.post('/leads',{'contactId':cid,'service':'A','source':'Zalo','ownerId':ids['qa_a']})
l3=a.post('/leads',{'contactId':cid,'service':'C1','source':'Zalo','ownerId':ids['qa_b']})
other=a.post('/leads',{'name':'QA Other','phone':'0901234568','service':'A1','source':'Website','ownerId':ids['qa_b']})
assert a.get('/contacts')['total']==2 and a.get('/leads')['total']==4
for term in ['0901234567','+84901234567','84 901 234 567','090-123-4567','nguyen van quang']:
 q=urllib.parse.quote(term)
 rows=a.get('/contacts?q='+q)['rows']
 assert len(rows)==1 and rows[0]['id']==cid and rows[0]['demandCount']==3, rows
 people=a.get('/search?q='+q)['people']
 assert len(people)==1 and people[0]['id']==cid and people[0]['demandCount']==3,people
api.check('phone formats and accent-insensitive person search: one row, three separately tracked demands')
assert a1.get('/contacts')['total']==1
assert a1.get('/contacts')['rows'][0]['demandCount']==2
assert a2.get('/contacts')['rows'][0]['demandCount']==1
assert set(x['id'] for x in a1.get('/contacts/'+str(cid)+'/overview')['leads'])=={l1['id'],l2['id']}
assert a1.get('/search?q=nguyen%20van%20quang')['people'][0]['demandCount']==2
a1.get('/leads/'+str(l3['id']),expected=404)
a1.get('/contacts/'+str(other['contactId'])+'/overview',expected=404)
api.check('Advisor counts and demand details scoped; hidden records rejected')
t=next(x['id'] for x in a.get('/templates') if x['active'] and x['service']=='A1')
e=a.post('/enrollments',{'leadId':l1['id'],'templateId':t,'tuitionAgreed':0,'referralAgreed':0})
assert a.get('/leads')['total']==4 and a.get('/leads?status=Caring')['total']==3
caring=a.get('/leads?status=Caring&size=1')
assert len(caring['rows'])==1 and sum(x['count'] for x in caring['stageTotals'])==3
api.check('Kanban stage totals independent of page size, same caring filter')
assert a.get('/contacts?q=nguyen%20van%20quang')['rows'][0]['enrollmentCount']==1
assert a.get('/contacts/'+str(cid)+'/overview')['enrollments'][0]['id']==e['id']
api.check('Converted need remains in all results, default Caring excludes it; person/enrollment exact link')
print('QA FIXTURE',cid,l2['id'],e['id'])
