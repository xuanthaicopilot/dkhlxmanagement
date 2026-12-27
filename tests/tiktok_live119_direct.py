"""End-to-end actual .NET DirectLive stdout -> queue -> SQLite using synthetic local-only Node fixture.
Run only against a fresh isolated Sandbox with tests/tiktok_live119_worker.mjs
mapped as Live__WorkerScript. Fixture names are synthetic, no real data."""
from pathlib import Path
import sys,os,time
from urllib.parse import urlparse
import smoke_api as api
api.BASE=sys.argv[1]
assert urlparse(api.BASE).hostname in ('localhost','127.0.0.1')
qa=api.Client();qa.login('admin', os.environ['DKHLX_QA_PASSWORD'])
assert qa.get('/contacts')['total']==0 and qa.get('/leads')['total']==0
rooms={'qa_direct_one':'7999000123001','qa_direct_two':'7999000123002'}
for ch,room in rooms.items():
    qa.post('/live/connect',{'uniqueId':ch})
    for _ in range(120):
        row=next((s for s in qa.get('/live/sessions') if s['externalRoomId']==room),None)
        if row is not None:
            detail=qa.get('/live/sessions/'+str(row['id']))
            if len(detail['rows'])==11 and detail['pending']==0: break
        time.sleep(.25)
    else: raise AssertionError('direct transport did not process all five kinds')
    assert detail['failed']==0
    assert {x['kind'] for x in detail['rows']}=={'Join','Gift','Follow','Share','Comment'}
    assert sum(x['kind']=='Join' for x in detail['rows'])==1
    assert len({x['contactId'] for x in detail['rows']})==4
    assert all(x['contactId'] and x['identityLinked'] for x in detail['rows'])
    api.check('DirectLive five kinds accepted; duplicate join suppressed; 4 contacts in session')
assert qa.get('/leads')['total']==0
review=qa.get('/live/quarantine')
assert review['count']==3,review
assert len(review['rows'])==3
assert {x['service'] for x in review['rows']}=={'A1',''},review
assert not qa.get('/live/quarantine?q=7123456789012345679')['rows']
assert len(qa.get('/live/quarantine?q=7123456789012345678')['rows'])==1
assert qa.get('/live/quarantine?q=7123456789012345680')['rows'][0]['service']==''
assert qa.get('/live/quarantine?q=7123456789012345681')['rows'][0]['service']==''
api.check('two channels: same UID one Contact and candidate; generic chat no candidate; Vietnamese bé does not become BE; ordinary Leads untouched')
for ch in rooms: qa.post('/live/disconnect',{'uniqueId':ch})
