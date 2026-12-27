"""Test temporary LIVE quarantine policy, never against production. Use fresh
Loopback Sandbox with Live__QuarantineTestLimit=2 and Live__QuarantineTestNowUtc.
Argument is 'cap' when now is before cutoff, 'expired' exactly at/after deadline."""
from datetime import datetime,timedelta,timezone
from urllib.parse import urlparse
import os,sys,time
import smoke_api as api
api.BASE=sys.argv[1]
assert urlparse(api.BASE).hostname in ('localhost','127.0.0.1')
mode=sys.argv[2]
assert mode in ('cap','expired')
a=api.Client(); a.login('admin',os.environ['DKHLX_QA_PASSWORD'])
anon=api.Client()
assert a.get('/leads')['total']==0
assert a.get('/live/quarantine')['count']==0
anon.get('/live/quarantine',expected=401)
a.post('/admin/users',{'username':'qa_quarantine_advisor','displayName':'QA Scope','password':os.environ['DKHLX_QA_PASSWORD'],'role':'Advisor'})
adv=api.Client();adv.login('qa_quarantine_advisor',os.environ['DKHLX_QA_PASSWORD'])
adv.get('/live/quarantine',expected=403)
now=datetime.now(timezone.utc)
def at(n): return (now-timedelta(minutes=1)+timedelta(seconds=n)).isoformat()
def channel(name):
    ch=a.post('/live/channels',{'channelExternalId':name,'username':name,'displayName':name})['id']
    a.put(f'/live/channels/{ch}',{'enabled':True})
    t=a.post('/integrations/clients',{'channelId':ch,'name':'synthetic','scopes':['live.events.write'],'days':1})['token']
    return t
def headers(t): return {'Authorization':'Bearer '+t,'X-Request-Time':str(int(time.time()))}
def room(t,k): return anon.post('/intake/live/sessions',{'externalRoomId':k,'startedAt':at(-60)},headers=headers(t))['id']
def event(key,user,kind='Comment',content='thi ở đâu ạ?',n=1):
    return {'sourceEventId':key,'externalUserId':user,'username':'qa_'+user,'displayName':'QA Viewer','kind':kind,
            'content':content,'occurredAt':at(n),'origin':'QA'}
def batch(t,s,events):
    return anon.post('/intake/live/interactions/batch',{'sessionId':s,'events':events},headers=headers(t))
def settle(s):
    for _ in range(200):
        d=a.get('/live/sessions/'+str(s))
        if d['pending']==0:
            assert d['failed']==0
            return d
        time.sleep(.25)
    raise AssertionError('queue not drained')
t1,t2=channel('qa_quarantine_first'),channel('qa_quarantine_second')
s1,s2=room(t1,'7999123456771'),room(t2,'7999123456772')
u1,u2,u3,u4='7123456789012345671','7123456789012345672','7123456789012345673','7123456789012345674'
one=event('one',u1)
assert batch(t1,s1,[event('join',u4,'Join','Join'),event('hello',u4,content='xin chào'),one,one,event('two',u2),event('three',u3)])=={'accepted':5,'duplicates':1}
first=settle(s1);assert len(first['rows'])==5
assert batch(t2,s2,[event('return',u1,n=2),event('again',u3,n=3),event('gift',u4,'Gift','Rose',4)])['accepted']==3
second=settle(s2);assert len(second['rows'])==3
assert all(r['contactId'] for r in first['rows']+second['rows'])
assert len(set(r['contactId'] for r in first['rows']+second['rows']))==4
assert a.get('/leads')['total']==0
assert adv.get('/leads')['total']==0
assert a.get('/dashboard')['newLeads']==0
assert all(s['newLeads']==0 for s in a.get('/live/sessions'))
review=a.get('/live/quarantine')
assert review['remaining']==(0 if mode=='cap' else 2),review
assert review['count']==(2 if mode=='cap' else 0),review
assert review['status']==('CapReached' if mode=='cap' else 'Expired'),review
assert len(review['rows'])==review['count']
assert len(a.get('/live/quarantine?q='+u1)['rows'])==(1 if mode=='cap' else 0)
assert any(('giới hạn' if mode=='cap' else 'hết 30 ngày') in x['reason'] for x in second['rows'])
api.check('every interaction retained, exact UID shared across channels, repeated key ignored, unknown service candidate only')
api.check('ordinary Lead/KPI unchanged, Admin-only review, durable cap/deadline status')
# Cap/deadline govern only *automatic* new LIVE candidates. An already
# approved manual ordinary Lead retains its ID, owner, source, service and history.
known=next(r["contactId"] for r in second["rows"] if r["kind"]=="Gift")
manual=a.post("/leads",{"contactId":known,"service":"A1","source":"Zalo","notes":"synthetic reviewed manual demand"})
lid=manual["id"]
before=a.get(f"/leads/{lid}")
assert batch(t2,s2,[event("known-return",u4,content="học bằng C1 học phí bao nhiêu?",n=5)])["accepted"]==1
later=settle(s2)
assert later["rows"][0]["leadId"]==lid
assert a.get("/leads")["total"]==1
assert a.get("/live/quarantine")["count"]==review["count"]
after=a.get(f"/leads/{lid}")
for field in ("id","contactId","service","source","ownerId","status","notes"):
    assert before.get(field)==after.get(field)
api.check("existing reviewed demand retains IDs, ownership, service and history after cap/deadline; no new ordinary Lead")
