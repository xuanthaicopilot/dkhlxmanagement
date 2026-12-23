"""Loopback on an isolated SQLite DB. Simulated legacy classification only; no production data."""
import os, sqlite3, tempfile, time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
from windows_acceptance import api, server

def run(env):
    a=api.Client(); a.login('admin')
    svc='A1'
    templates=lambda: a.get('/templates')
    original=next(x for x in templates() if x['isDefault'] and x['service']==svc)
    def enrollment(n, template):
        lead=a.post('/leads',dict(name='QA '+str(n),phone='09005555'+str(n).zfill(2),service=template['service'],source='QA'))
        return a.post('/enrollments',dict(leadId=lead['id'],templateId=template['id'],tuitionAgreed=0,referralAgreed=0))['id']
    def get(eid):
        return a.get('/enrollments/'+str(eid))
    first=enrollment(1,original)
    old=get(first)
    alternate=a.post('/templates',dict(name='QA A1 phiên bản khác',service=svc,steps=[dict(title='QA Bước mới')]))['id']
    current=next(x for x in templates() if x['isDefault'] and x['service']==svc)
    chosen=alternate if current['id']!=alternate else original['id']
    a.put(f'/templates/{chosen}/default',dict(expectedDefaultId=current['id']+100000),expected=409)
    a.put(f'/templates/{chosen}/default',dict(expectedDefaultId=current['id']))
    assert next(x['id'] for x in templates() if x['isDefault'] and x['service']==svc)==chosen
    assert get(first)['steps']==old['steps']
    api.check('Admin picks effective default with stale-version rejection; old journey preserved')

    code=next(x['code'] for x in a.get('/v3/services') if x['legacyCode']==svc)
    rows=a.get('/v3/document-templates?service='+code)['rows']
    rev=rows[0]['revision'] if rows else 0
    payload=dict(serviceCode=code,policyRef='DKHLX:CHECKLIST',effectiveAt=datetime.now(timezone.utc).isoformat(),
        expectedRevision=rev, items=[dict(code='proof',title='Giấy tờ QA phiên bản mới',required=True)])
    a.post('/v3/document-templates',dict(payload,expectedRevision=rev+10),expected=409)
    a.post('/v3/document-templates',payload)
    current=next(x for x in templates() if x['id']==chosen)
    newest=enrollment(2,current)
    assert [x['title'] for x in get(newest)['documents']]==['Giấy tờ QA phiên bản mới']
    assert get(first)['documents']==old['documents']
    api.check('Explicitly published checklist used on new enrollment even if Documents module is off; older snapshot unchanged')
    active=get(newest)
    a.put(f'/finance/{newest}/fees',dict(version=active['version'],tuitionAgreed=1000000,referralAgreed=0))
    active=get(newest)
    change=dict(version=active['version'],status='Active',handoverStatus='NotSent')
    a.put(f'/enrollments/{newest}',change,expected=400)
    first_execution=next(r for r in active['steps'] if not r['title'].startswith(('Ghi danh','Kiểm tra','Tiếp nhận','Xác minh thông tin')))
    stage=f'/enrollments/{newest}/steps/{first_execution["id"]}'
    stage_change=dict(version=first_execution['version'],status='InProgress')
    a.put(stage,stage_change,expected=400)
    a.post('/finance/payments',dict(enrollmentId=newest,kind='TuitionReceipt',recipient='DKHLX',method='Cash',
        amount=1000000,paidAt=datetime.now(timezone.utc).isoformat(),operationId=str(uuid4())))
    a.put(stage,stage_change)
    a.put(f'/enrollments/{newest}',dict(change,version=get(newest)['version']))
    api.check('A1 enrollment allowed before receipt; activate/start fulfillment requires full tuition')


    other=next(x for x in templates() if x['service']=='Khác' and x['isDefault'])
    legacy=enrollment(3,other)
    processed=enrollment(4,other)
    old_proc=get(processed)
    step=old_proc['steps'][0]
    a.put(f'/enrollments/{processed}/steps/{step["id"]}',dict(version=step['version'],status='Done',notes='QA existing'))
    with sqlite3.connect(str(Path(env['DataDir'])/'dkhlx.db')) as sql:
        sql.executemany('UPDATE Enrollments SET Service = ? WHERE Id = ?', [('Tra cứu GPLX',legacy),('Tra cứu GPLX',processed)])
    backup=get(legacy)
    assert backup['templateService']=='Khác'
    a.put(f'/enrollments/{processed}/journey-repair',dict(version=get(processed)['version'],reason='QA'),expected=400)
    assert get(processed)['steps'][0]['notes']=='QA existing'
    browser=os.getenv('DKHLX_TEST_BROWSER')
    if browser:
        from playwright.sync_api import sync_playwright, expect
        with sync_playwright() as pw:
            b=pw.chromium.launch(executable_path=browser,args=['--no-sandbox'])
            p=b.new_page(viewport=dict(width=390,height=900),locale='vi-VN')
            p.goto(api.BASE+'/Login?ui=react#/students/'+str(legacy))
            p.locator('#username').fill('admin')
            p.locator('#password').fill(api.PASS)
            p.get_by_role('button',name='Đăng nhập',exact=True).click()
            p.get_by_role('button',name='Đổi về mẫu đúng dịch vụ',exact=True).click()
            p.get_by_label('Lý do').fill('QA giữ lịch sử')
            p.get_by_role('button',name='Lưu',exact=True).click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            expect(p.get_by_text('Đã tải lại hồ sơ.',exact=True)).to_be_visible()
            expect(p.get_by_role('button',name='Đổi về mẫu đúng dịch vụ',exact=True)).to_have_count(0)
            expect(p.get_by_text('Lớp dự kiến chưa giữ chỗ.',exact=False)).to_have_count(0)
            b.close()
        api.check('Real React 390px: detect wrong template and repair safe legacy record')
    else:
        a.put(f'/enrollments/{legacy}/journey-repair',dict(version=backup['version'],reason='QA giữ lịch sử'))
    fixed=get(legacy)
    assert fixed['templateService']=='Tra cứu GPLX' and fixed['id']==legacy
    assert fixed['steps']!=backup['steps'] and fixed['documents']
    api.check('Untouched old mismatch repaired; processed legacy history preserved')

if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='dkhlx-journeys-qa-') as d,server(Path(d)) as env:
        run(env)
