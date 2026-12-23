"""Loopback-only real API and React acceptance for record archive and Advisor receipts."""
import os
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from windows_acceptance import api, server

NOW = datetime.now(timezone.utc).isoformat()
REASON = 'Chỉ là dữ liệu giả'


def run():
    admin = api.Client()
    admin.login('admin')
    def account(user, role):
        return admin.post('/admin/users', dict(username=user, displayName=user,
            password=api.PASS, role=role))['id']

    aid = account('advisor_a', 'Advisor')
    bid = account('advisor_b', 'Advisor')
    account('finance_qa', 'Finance')
    a, b, finance = api.Client(), api.Client(), api.Client()
    a.login('advisor_a'); b.login('advisor_b'); finance.login('finance_qa')
    def lead(user, serial, **extra):
        return user.post('/leads', dict(name='QA lead '+str(serial), phone='09004000'+str(serial).zfill(2),
            service='B tự động', source='QA', **extra))
    def record_path(scope, rid):
        return '/record-archive/'+scope+'/'+str(rid)
    def move(user, scope, rid, ver, **kw):
        return user.post(record_path(scope,rid), dict(version=ver,reason=REASON), **kw)
    def restore(scope, rid):
        row = next(x for x in admin.get('/record-archive') if x['scope']==scope and x['id']==rid)
        return admin.post(record_path(scope,rid)+'/restore',dict(version=row['version'],reason=REASON))

    made = lead(a,1,followUpAt=NOW)
    p = '/leads/'+str(made['id'])
    assert a.get(p)['canArchive']
    ver = a.get(p)['version']
    move(a,'Lead',made['id'],ver,expected=400,csrf=False)
    move(b,'Lead',made['id'],ver,expected=404)
    move(finance,'Lead',made['id'],ver,expected=403)
    move(a,'Lead',made['id'],str(uuid4()),expected=409)
    move(a,'Lead',made['id'],ver)
    assert not any(row['id']==made['id'] for row in admin.get('/leads')['rows'])
    admin.get(p,expected=404)
    a.get(p,expected=404)
    assert not any(row['leadId']==made['id'] for row in admin.get('/activities'))
    a.get('/record-archive',expected=403)
    a.post(record_path('Lead',made['id'])+'/restore',dict(version=ver,reason=REASON),expected=403)
    restore('Lead',made['id'])
    assert a.get(p)['canArchive']
    assert any(row['leadId']==made['id'] for row in admin.get('/activities'))
    api.check('Own source Lead: CSRF, stale version, normal visibility, invisible linked task, Admin-only restoration')

    reassigned = lead(a,2)['id']
    preview = admin.get(f'/assignments/Lead/{reassigned}')
    admin.post(f'/assignments/Lead/{reassigned}',dict(version=preview['version'],ownerId=bid,reason=REASON,
        items=[dict(id=r['id'],version=r['version']) for r in preview['items']]))
    a.get(f'/leads/{reassigned}',expected=404)
    row = b.get(f'/leads/{reassigned}')
    assert not row['canArchive']
    move(a,'Lead',reassigned,row['version'],expected=404)
    move(b,'Lead',reassigned,row['version'],expected=404)
    move(admin,'Lead',reassigned,row['version'])
    restore('Lead',reassigned)
    api.check('Transfer does not assign creator permissions or recover creator visibility')

    absent = lead(admin,3,ownerId=aid)
    template = next(x['id'] for x in admin.get('/templates') if x['service']=='B tự động' and x['active'])
    draft = a.post('/enrollments',dict(contactId=absent['contactId'],templateId=template,tuitionAgreed=0,referralAgreed=0))['id']
    ver = a.get(f'/enrollments/{draft}')['version']
    move(a,'Enrollment',draft,ver)
    admin.get(f'/enrollments/{draft}',expected=404)
    finance.get(f'/finance/{draft}',expected=404)
    restore('Enrollment',draft)
    a.get(f'/enrollments/{draft}')
    api.check('Own direct draft Enrollment is restorable and hidden from finance/detail')

    job = a.post('/activities',dict(title='QA bắt đầu',kind='Other'))['id']
    jobrow = next(x for x in a.get('/activities') if x['id']==job)
    assert jobrow['canArchive']
    move(b,'Activity',job,jobrow['version'],expected=404)
    move(a,'Activity',job,jobrow['version'])
    assert not any(x['id']==job for x in admin.get('/activities'))
    restore('Activity',job)
    assert any(x['id']==job for x in a.get('/activities'))
    api.check('Own manual task archive and restore without link loss')

    mainlead = lead(a,4)
    eid = admin.post('/enrollments',dict(leadId=mainlead['id'],templateId=template,
        tuitionAgreed=1000000,referralAgreed=0))['id']
    conv = f"/leads/{mainlead['id']}"
    converted = admin.get(conv)
    edit = dict(status='Converted',service=converted['service'],source='Zalo',notes='QA updated',
        referralSource='QA referral',campaign='QA campaign',version=converted['version'],
        followUpAt=converted['followUpAt'])
    admin.put(conv,edit)
    assert admin.get(conv)['campaign']=='QA campaign'
    now_row = admin.get(conv)
    a.put(conv,dict(edit,version=now_row['version']),expected=400)
    admin.put(conv,dict(edit,status='New',version=now_row['version']),expected=400)
    move(admin,'Lead',mainlead['id'],now_row['version'],expected=400)
    api.check('Admin edit of converted Lead metadata preserves protected enrollment state')

    path = '/finance/payments'
    pay = dict(enrollmentId=eid,kind='TuitionReceipt',recipient='DKHLX',method='Bank',amount=250000,
        paidAt=NOW,operationId=str(uuid4()),reference='QA-TXN-001')
    a.post(path,pay,csrf=False,expected=400)
    b.post(path,pay,expected=404)
    a.post(path,dict(pay,kind='TuitionRefund'),expected=403)
    a.post(path,dict(pay,recipient='Partner'),expected=403)
    a.post(path,dict(pay,reference=''),expected=400)
    rid = a.post(path,pay)['id']
    assert a.post(path,pay)==dict(id=rid,duplicate=True)
    a.post(path,dict(pay,amount=250001),expected=400)
    a.post(path,dict(pay,operationId=str(uuid4())),expected=400)
    a.post(path,dict(pay,amount=1000000,reference='QA-TOO-MUCH',operationId=str(uuid4())),expected=400)
    a.get('/finance',expected=403)
    a.get('/finance/'+str(eid),expected=403)
    a.put(f'/finance/{eid}/fees',dict(tuitionAgreed=0),expected=403)
    admin.request('/api'+path+'/'+str(rid),'DELETE',{},expected=404)
    assert sum(p['amount'] for p in finance.get(f'/finance/{eid}')['payments'])==250000
    api.check('Advisor receipt is append-only, scoped and idempotent; refund, caps and finance reports protected')

    if not os.getenv('DKHLX_TEST_BROWSER'):
        return
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ['DKHLX_TEST_BROWSER'],args=['--no-sandbox'])
        p = browser.new_page(viewport=dict(width=390,height=900), locale='vi-VN')
        p.goto(api.BASE+'/Login?ui=react#/students/'+str(eid))
        p.locator('#username').fill('advisor_a')
        p.locator('#password').fill(api.PASS)
        p.get_by_role('button',name='Đăng nhập',exact=True).click()
        p.get_by_role('button',name='Ghi nhận học phí',exact=True).click()
        p.get_by_label('Số tiền (₫)').fill('100000')
        p.get_by_label('Phương thức').select_option('Bank')
        p.get_by_label('Mã chứng từ').fill('QA-UI-REV')
        p.get_by_role('button',name='Lưu',exact=True).click()
        p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(p.get_by_text('Đã tải lại hồ sơ.',exact=True)).to_be_visible()
        assert sum(p['amount'] for p in finance.get(f'/finance/{eid}')['payments'])==350000
        p.goto(api.BASE+'/#/leads/'+str(made['id']))
        p.get_by_role('button',name='Xóa (có thể khôi phục)',exact=True).click()
        dialog = p.locator('dialog')
        dialog.get_by_label('Lý do').fill(REASON)
        dialog.get_by_role('button',name='Xóa (có thể khôi phục)',exact=True).click()
        p.wait_for_url('**/#/leads')
        admin.get('/leads/'+str(made['id']),expected=404)
        browser.close()
    api.check('React mobile path: Advisor can post receipt and archive Lead through real UI')


if __name__ == '__main__':
    with TemporaryDirectory(prefix='dkhlx-record-archive-qa-') as folder, server(Path(folder)):
        run()
