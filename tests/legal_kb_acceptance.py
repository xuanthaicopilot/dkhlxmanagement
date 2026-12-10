"""Disposable .NET Release + SQLite, synthetic documents only; no network provider."""
import copy, os, tempfile, sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
import windows_acceptance as qa

PREFIX='/admin/legal-kb'
COUNTS={'DUNG':53,'GO_QUARANTINE':22,'HA_QUARANTINE':23,'SAI':1,'THIEU_DIEU_KIEN':3,'NGUON_YEU':16,'KHONG_KIEM_CHUNG_DUOC':55}
Q='Câu hỏi giả lập QA'; ANSWER='Câu trả lời giả lập QA'; SERVICE='Cấp đổi GPLX'
TODAY=datetime.now(timezone(timedelta(hours=7))).date()
def package():
    verdicts=[k for k,n in COUNTS.items() for _ in range(n)]
    return dict(schema='dkhlx-legal-import-v1',manifest=dict(expectedCount=173,itemCount=173,sourceCount=60,watchCount=0,
        verdictCounts=COUNTS,priorCounts={'review':97,'quarantine':76},inputs=[dict(role=r,name=r,sha256='0'*64) for r in ['seed','registry','review']]),
        items=[dict(slug=f'qa-{i}',title=f'QA {i}',body='Synthetic only',verdict=v,priorStatus='review' if i<97 else 'quarantine',sourceLocation={'row':i+1}) for i,v in enumerate(verdicts)],
        sources=[dict(id=f'S{i}',title='Synthetic only') for i in range(60)],watchlist=[],corrections=[])
def run(root):
    def login(user):
        x=qa.api.Client();x.login(user);return x
    dbpath=root/'data'/'dkhlx.db'
    with qa.server(root) as env:
        a=login('admin')
        created=a.post('/leads',dict(name='QA only',phone='0900000011',service=SERVICE,source='Website'))
        lead=created['id']
        for name,role in [('approver','Admin'),('advisor','Advisor')]:
            a.post('/admin/users',dict(username=name,displayName=name,role=role,password=qa.api.PASS))
    with closing(sqlite3.connect(dbpath)) as db:db.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchall()
    qa.backup_command(env,'migrate-live-replay',root/'before.db','--confirm-offline')
    with sqlite3.connect(dbpath) as db:
        db.execute("INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled) VALUES (1,'qa','qa','QA',0)")
        db.executescript("""
            INSERT INTO LiveSessions (Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt)
                VALUES (1,1,'qa-ended',datetime('now','-1 hour'),datetime('now','-5 minutes'));
            INSERT INTO IntegrationClients(Id,LiveChannelId,Name,Scopes,KeyHash,Enabled,CreatedAt,ExpiresAt)
                VALUES ('qa',1,'QA','','',0,'2026-01-01','2026-01-01');
        """)
        db.execute("""
            INSERT INTO LiveInteractions(Id,LiveSessionId,ClientId,SourceEventId,ExternalUserId,Username,DisplayName,
                Kind,Content,OccurredAt,ReceivedAt,ContactId,LeadId,State,Attempts,NextAttemptAt,ErrorCode,Reason,
                CreatedContact,CreatedLead,Answered)
            VALUES (100,1,'qa','qa-comment','qa-user','qa_user','QA','Comment',?,
                datetime('now','-6 minutes'),CURRENT_TIMESTAMP,?,?,'Processed',0,CURRENT_TIMESTAMP,'','',0,0,0)
        """,(Q,created['contactId'],lead))
    with qa.server(root):
        a=login('admin'); b=login('approver'); advisor=login('advisor')
        score=a.post(f'/leads/{lead}/intelligence/score',dict(evidenceId=100,intent=4,readiness=3,daysUntilService=7))
        assert score['eligibility']=='ELIGIBLE'
        queue=a.get(f'/care-copilot/queue?leadId={lead}')[0]
        assert (queue['score'],queue['grade'],queue['eligibility'])==(score['total'],score['grade'],'ELIGIBLE')
        assert queue['state']=='VERIFY_ZALO'
        p=package(); a.post(PREFIX+'/init',{});advisor.get(PREFIX+'/items',expected=403)
        a.post(PREFIX+'/import?dryRun=true',p);assert a.get(PREFIX+'/items')['items']==[]
        assert not a.get(PREFIX+'/sources')['sources']
        assert a.post(PREFIX+'/import?dryRun=false',p)['created']==173
        assert a.post(PREFIX+'/import?dryRun=false',p)['unchanged']
        assert all(x['state'] in ['Review','Quarantine'] for x in a.get(PREFIX+'/items')['items'])
        path=f'/care-copilot/{lead}/preview';advisor.post(path,{'question':Q},expected=404)
        a.post(path,{'question':Q},expected=409)
        conv=a.post('/conversations',dict(leadId=lead,channelId=1,provider='TikTok',externalId='QA',evidence='Synthetic binding'))['id']
        consent=lambda state:a.post(f'/leads/{lead}/permission',dict(channel='TikTok',purpose='Consultation',state=state,evidence='QA'))
        consent('Granted')
        with sqlite3.connect(dbpath) as db:
            db.execute("INSERT INTO Messages(ConversationId,ExternalId,Direction,Content,State,Sender,At,PhoneReview) VALUES (?,'qa-in','Inbound',?,'Received','Customer',CURRENT_TIMESTAMP,'')",(conv,Q))
        preview=lambda:a.post(path,dict(question=Q))
        def held():assert preview()['answer'] is None
        held()
        source=dict(id='S0',status='VerifiedEffective',title='TEST ONLY',documentNumber='QA',url='https://fixture.gov.vn/test',
                    body='Synthetic evidence text for testing',effectiveFrom='2000-01-01',reason='Synthetic QA')
        a.post(PREFIX+'/sources',{**source,'url':'https://datafiles.chinhphu.vn.example.com/e'},expected=400)
        a.post(PREFIX+'/sources',source)
        claim=dict(id='QA',text=ANSWER,question=Q,sourceId='S0',provision='TEST',quote=source['body'],service=SERVICE,region='*',effectiveFrom=TODAY.isoformat())
        def act(slug,action,v,user=a,status=200,**extra):
            return user.post(f'{PREFIX}/items/{slug}/{action}',dict(version=v,reason='Synthetic QA',**extra),expected=status)
        def review(slug,v,c):return act(slug,'review',v,title='TEST',body=ANSWER,claims=[c])['version']
        slug='qa-172';act(slug,'publish',1,status=400)
        v=1
        for bad in [dict(quote='Absent evidence excerpt'),dict(conflicts=['unresolved']),dict(effectiveFrom=(TODAY+timedelta(days=1)).isoformat()),dict(effectiveFrom='2000-01-01',effectiveTo=TODAY.isoformat())]:
            v=review(slug,v,{**claim,**bad});act(slug,'verify',v,status=400);held()
        v=review(slug,v,claim);act(slug,'verify',v);act(slug,'approve',v,status=400);act(slug,'approve',v,b);held();act(slug,'publish',v,b)
        result=preview();assert result['answer']==ANSWER,result
        row=a.get(f'/care-copilot/queue?leadId={lead}')[0]
        req=dict(proof=result['proof'],question=Q,itemId=slug,version=str(v),save=True,threadId=conv,inboundId=row['inboundId'])
        draft=a.post(path,req);assert draft['state']=='Draft'
        a.post(f"/conversations/{conv}/messages/{draft['id']}/approve",expected=400)
        # Multiple fully attested matching claims cannot be resolved by record order.
        alt='qa-0';n=review(alt,1,claim);act(alt,'verify',n);act(alt,'approve',n,b);act(alt,'publish',n,b);held()
        act(alt,'unpublish',n);assert preview()['answer']==ANSWER
        act(slug,'unpublish',v);held();a.post(path,req,expected=409)
        n=review(slug,v,claim);act(slug,'verify',n);act(slug,'approve',n,b);act(slug,'publish',n,b)
        fresh=preview(); updated={**req,'version':str(n),'proof':fresh['proof']}
        second=a.post(path,updated);assert second['state']=='Draft'
        a.post(PREFIX+'/sources',{**source,'status':'Withdrawn'});held()
        assert a.get(f'{PREFIX}/items/{slug}')['state']=='Suspended'
        a.post(path,updated,expected=409)
        with closing(sqlite3.connect(dbpath)) as db:
            states=[db.execute('SELECT State FROM Messages WHERE Id=?',(x['id'],)).fetchone()[0] for x in (draft,second)]
            assert states==['Cancelled','Cancelled'],states
        # A changed private import must suspend old published evidence; dry runs and unchanged entries do not.
        def republish(current):
            nn=review(slug,current,claim);act(slug,'verify',nn);act(slug,'approve',nn,b);act(slug,'publish',nn,b)
            rr={**req,'version':str(nn),'proof':preview()['proof']};return nn,rr,a.post(path,rr)
        a.post(PREFIX+'/sources',source);n,savereq,third=republish(n)
        modified=copy.deepcopy(p)
        modified['items'][-1]['verdict']='SAI'
        a.post(PREFIX+'/import?dryRun=true',modified,expected=400)
        modified['manifest']['verdictCounts']['KHONG_KIEM_CHUNG_DUOC']-=1
        modified['manifest']['verdictCounts']['SAI']+=1
        malformed=copy.deepcopy(p);malformed['items'][0]['slug']='not-the-same-item'
        a.post(PREFIX+'/import?dryRun=true',malformed,expected=400)
        malformed=copy.deepcopy(p);malformed['sources'][0]['id']='not-the-same-source'
        a.post(PREFIX+'/import?dryRun=false',malformed,expected=400)
        assert a.post(PREFIX+'/import?dryRun=true',modified)['changedItems']==1 and preview()['answer']==ANSWER
        assert a.post(PREFIX+'/import?dryRun=false',modified)['created']==1
        held();a.post(path,savereq,expected=409)
        detail=a.get(f'{PREFIX}/items/{slug}');assert detail['state']=='Quarantine' and detail['verdict']=='SAI' and any(x['version']==n and x['state']=='Suspended' for x in detail['versions'])
        n,savereq,fourth=republish(detail['version'])
        modified['sources'][0]['title']='Registry source correction'
        assert a.post(PREFIX+'/import?dryRun=true',modified)['changedSources']==1 and preview()['answer']==ANSWER
        assert a.post(PREFIX+'/import?dryRun=false',modified)['created']==0
        held();a.post(path,savereq,expected=409)
        assert a.get(f'{PREFIX}/items/{slug}')['state']=='Suspended'
        assert [s['status'] for s in a.get(PREFIX+'/sources')['sources'] if s['id']=='S0']==['Unverified']
        with closing(sqlite3.connect(dbpath)) as db:
            assert all(db.execute('SELECT State FROM Messages WHERE Id=?',(r['id'],)).fetchone()==('Cancelled',) for r in (third,fourth))
        consent('Withdrawn');a.post(path,req,expected=409)
        a.post(f'/conversations/{conv}/messages/send',expected=503)
        assert len(a.get(f'/conversations/{conv}/messages')['rows'])==5
        assert a.get(f'{PREFIX}/items/{slug}')['history']
if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='qa-legal-') as d,patch.dict(os.environ,LEGAL_KB_ENABLED='true',CARE_COPILOT_ENABLED='true',LEAD_SCORING_ENABLED='true'):run(Path(d))
    print('PASS real-host synthetic legal KB: import, workflow, effective dates, retrieval, consent, draft and withdrawal')
