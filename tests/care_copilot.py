"""Local Release host + disposable SQLite + synthetic FAQ. No provider or production data."""
from contextlib import closing, nullcontext
import argparse, json, os, sqlite3, tempfile
from pathlib import Path
from unittest.mock import patch
import windows_acceptance as qa
from playwright.sync_api import sync_playwright, expect

def run(root, api_only):
    src=root/'fixture.json'
    article=dict(itemId='fixture', version='v1', claimId='C1',sourceId='S1',aliases=['Câu hỏi giả lập'],services=['Cấp đổi GPLX'],
        regions=['*'],articleStatus='Published',versionStatus='Published',claimStatus='Approved',effectiveFrom='2020-01-01',
        effectiveUntil=None,customerFacing=True,evidenceVerified=True,dependenciesResolved=True,conflictFree=True,unconditional=True,
        provisionStatus='VerifiedEffective',answer='Nội dung thử nghiệm',sourceUrl='https://fixture.gov.vn/test',documentNumber='TEST',provision='TEST')
    src.write_text(json.dumps(dict(schema='care-kb-v1',items=[article])),encoding='utf-8')
    with patch.dict(os.environ,{'CARE_COPILOT_ENABLED':'true','LEAD_SCORING_ENABLED':'true','CareCopilot__KnowledgeSnapshotPath':str(src)}):
        a=qa.api.Client()
        with qa.server(root) as env:
            me=a.login('admin')
            assert me['careCopilotEnabled']
            a.get('/care-copilot/queue',expected=503)
            lead=a.post('/leads',dict(name='QA Care',phone='0900000011',service='Cấp đổi GPLX',source='Website'))
            other=a.post('/leads',dict(contactId=lead['contactId'],service='A1',source='Website'))
            detail=a.get('/leads/'+str(lead['id']))
            a.put('/leads/'+str(lead['id'])+'/grade',dict(score=87,grade='Hot',version=detail['version']))
            a.post('/admin/users',dict(username='qa_care',displayName='QA Other',role='Advisor',password=qa.api.PASS))
        with closing(sqlite3.connect(root/'data'/'dkhlx.db')) as offline:
            offline.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchall()
        qa.backup_command(env,'migrate-live-replay',root/'before.db','--confirm-offline')
        with closing(sqlite3.connect(root/'data'/'dkhlx.db')) as db:
            db.execute("INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled) VALUES (1,'qa-care','qa','QA',0)")
            db.commit()
        with qa.server(root),(nullcontext() if api_only else sync_playwright()) as pw:
            a=qa.api.Client();a.login('admin')
            hidden=qa.api.Client();hidden.login('qa_care')
            assert hidden.get('/care-copilot/queue')==[]
            path=f"/care-copilot/{lead['id']}/preview"
            hidden.post(path,{'question':'QA'},expected=404)
            def row(i=lead['id']):
                return a.get(f'/care-copilot/queue?leadId={i}')[0]
            assert row()['state']=='VERIFY_ZALO' and row()['score']==87 and row(other['id'])['state']=='CHECK_FIT'
            a.post(path,{'question':'QA'},expected=409)
            conv=a.post('/conversations',dict(leadId=lead['id'],channelId=1,provider='TikTok',externalId='QA',evidence='Synthetic binding'))['id']
            perm=f"/leads/{lead['id']}/permission"
            def consent(state):
                a.post(perm,dict(channel='TikTok',purpose='Consultation',state=state,evidence='QA'))
            consent('Granted')
            # Synthetic inbound event without configuring a live connector.
            with closing(sqlite3.connect(root/'data'/'dkhlx.db')) as db:
                db.execute("INSERT INTO Messages(ConversationId,ExternalId,Direction,Content,State,Sender,At,PhoneReview) VALUES (?,'qa-in','Inbound','Câu hỏi giả lập','Received','Customer',CURRENT_TIMESTAMP,'')",(conv,));db.commit()
            # A newer binding with no received messages must not hide the real customer's thread.
            a.post('/conversations',dict(leadId=lead['id'],channelId=1,provider='TikTok',externalId='QA-empty',evidence='Synthetic binding'))
            r=row();assert r['threadId']==conv and r['channel']=='TikTok' and r['state']=='READY' and 'phone' not in r
            unknown=a.post(path,dict(question='Câu ngoài phạm vi'));assert unknown['status']=='NeedsReview' and unknown['answer'] is None
            if not api_only:
                browser=pw.chromium.launch(executable_path=os.environ.get('DKHLX_CHROMIUM') or None)
                page=browser.new_page(viewport={'width':390,'height':844})
                page.goto(qa.api.BASE+'/Login')
                page.get_by_label('Tên đăng nhập').fill('admin')
                page.get_by_label('Mật khẩu').fill(qa.api.PASS)
                page.get_by_role('button',name='Đăng nhập',exact=True).click()
                page.goto(qa.api.BASE+'/#/leads')
                page.get_by_role('button',name='Hàng đợi chăm sóc',exact=True).click()
                page.get_by_role('button',name='Tra kho tri thức',exact=True).click()
                page.get_by_role('dialog').get_by_role('button',name='Lưu',exact=True).click()
                expect(page.get_by_text(article['answer'],exact=True)).to_be_visible()
                page.get_by_role('button',name='Lưu nháp vào hội thoại',exact=True).click()
                expect(page.get_by_text(article['answer'],exact=True)).to_be_visible()
                browser.close()
            preview=a.post(path,dict(question='Câu hỏi giả lập'))
            save=dict(proof=preview['proof'],question='Câu hỏi giả lập',itemId='fixture',version='v1',save=True,threadId=conv,inboundId=r['inboundId'])
            a.post(path,save,csrf=False,expected=400)
            saved=a.post(path,save);assert saved['state']=='Draft' and a.post(path,save)['id']==saved['id']
            # Replacing a file without bumping its labels must invalidate the original preview.
            other_article={**article,'claimId':'C2','aliases':['Câu thứ hai'],'answer':'Thử câu trả lời thứ hai'}
            src.write_text(json.dumps(dict(schema='care-kb-v1',items=[{**article,'answer':'Nội dung đã thay đổi'},other_article])),encoding='utf-8')
            a.post(path,save,expected=409)
            second=a.post(path,dict(question='Câu thứ hai'))
            second_save={**save,'question':'Câu thứ hai','proof':second['proof']}
            two=a.post(path,second_save);assert two['id']!=saved['id'] and a.post(path,second_save)['id']==two['id']
            a.post(f"/conversations/{conv}/messages/{saved['id']}/approve",expected=400)
            hist=a.get(f"/leads/{lead['id']}/interactions?source=Care")
            assert any('KnowledgeDraft' in h['detail'] and 'fixture.gov.vn' in h['detail'] and 'C1' in h['detail'] for h in hist)
            assert len(a.get(f'/conversations/{conv}/messages')['rows'])==3
            a.post(f'/conversations/{conv}/state/takeover');a.post(path,save,expected=409)
            consent('Withdrawn');a.post(path,save,expected=409)
            a.post(f'/conversations/{conv}/messages/send',expected=503)
        with patch.dict(os.environ,{'CARE_COPILOT_ENABLED':'false'}), qa.server(root):
            a=qa.api.Client();assert not a.login('admin')['careCopilotEnabled'];a.get('/care-copilot/queue',expected=404)
    print('PASS: role/CSRF, per-service lead, manual grade, phone not consent, inbound fallback, approved preview/save, retry, withdrawal, no send, flag off.' + (' API-only.' if api_only else ' Chromium mobile UI passed.'))

if __name__=='__main__':
    args=argparse.ArgumentParser();args.add_argument('--api-only',action='store_true')
    with tempfile.TemporaryDirectory(prefix='qa-care-') as folder: run(Path(folder), args.parse_args().api_only)
