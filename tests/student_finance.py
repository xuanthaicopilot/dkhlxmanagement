"""Direct intake and student finance regression: real Release host, disposable SQLite only."""
import os
import re
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode
from uuid import uuid4

import smoke_api as api
import windows_acceptance as qa


def op():
    return str(uuid4())


def account(admin, name, role, **extra):
    admin.post('/admin/users', dict(username=name, displayName=name, password=api.PASS, role=role, **extra))
    client = api.Client()
    client.login(name)
    return client


def checks():
    a = api.Client()
    a.login('admin')
    templates = {x['service']: x['id'] for x in a.get('/templates') if x['active']}

    def row(key):
        return a.get(f'/finance/{key}')

    def overview(key):
        return next(x for x in a.get('/finance')['rows'] if x['id'] == key)

    assert a.get('/meta')['studentFinance']
    before = a.get('/leads')['total']
    person = dict(name='QA học viên', phone='0900000874')
    cid = a.post('/contacts', person)['id']
    a.post('/contacts', dict(person, phone='+84900000874'), expected=409)
    advisor = account(a, 'qa_direct', 'Advisor')
    student = account(a, 'qa_portal', 'Student', contactId=cid)
    advisor.post('/contacts', dict(person, phone='0900000875'), expected=403)
    advisor.get('/finance', expected=403)
    advisor.get(f'/contacts/{cid}/overview', expected=404)
    api.check('direct profile; normalized duplicate rejected and staff scope respected')

    lost = dict(procedure='Lost', licenseClass='B', medical='Self', lookup=True, correction=True,
                quotedPrice=1500000, serviceCost=700000, lookupCost=100000, correctionCost=150000, revenueBasis='Service')
    registration = dict(contactId=cid, templateId=templates['Cấp đổi GPLX'], operationId=op(), deal=lost)
    e = a.post('/enrollments', registration)['id']
    a.post('/enrollments', registration, expected=409)
    assert a.get(f'/enrollments/{e}')['leadId'] is None
    assert row(e)['deal']['medicalCost'] == row(e)['deal']['medicalFee'] == 0
    assert row(e)['adjustedTotal'] == 1900000 and row(e)['margin'] == 950000
    a.post('/enrollments', dict(registration, operationId=op(), deal=dict(lost, medicalCost=1)), expected=400)
    a.post('/enrollments', dict(registration, operationId=op(), templateId=templates['A1'],
                                deal=dict(lost, procedure='Standard')), expected=400)
    api.check('lost + lookup + correction; no self-exam fee or cost, invalid extras and duplicate operation rejected')

    partner = a.post('/partners', dict(name='QA thu hộ', active=True))['id']
    center = dict(lost, procedure='Exchange', medical='Center', medicalCost=180000, revenueBasis='Referral',
                  lookup=False, correction=False, lookupCost=None, correctionCost=None)
    e2 = a.post('/enrollments', dict(registration, partnerId=partner, deal=center, operationId=op(), referralAgreed=300000))['id']
    assert row(e2)['adjustedTotal'] == 1700000 and row(e2)['margin'] == -580000
    totals = a.get('/finance')
    assert totals['totals']['margin'] == totals['byEmployee'][0]['margin'] == 370000
    for term, key in [('Cấp mất GPLX', e), ('Cấp đổi GPLX', e2)]:
        assert [x['id'] for x in a.get('/finance?' + urlencode({'q': term}))['rows']] == [key]
        assert [x['id'] for x in a.get('/enrollments?' + urlencode({'service': term}))['rows']] == [key]
    assert 'Cấp mất' in next(x for x in student.get('/portal/enrollments') if x['id'] == e)['service']
    assert 'Cấp mất' in next(x for x in a.get(f'/v3/students/{cid}')['enrollments'] if x['id'] == e)['service']
    api.check('center examination, pass-through not counted as revenue; service and employee totals agree')

    profile = dict(name='QA hồ sơ mới', phone='0900000875')
    broken = dict(newContact=profile, templateId=999999, operationId=op(), deal=lost)
    a.post('/enrollments', broken, expected=400)
    assert a.get('/contacts?q=0900000875')['total'] == 0
    upgrade = dict(procedure='Upgrade', fromClass='B', licenseClass='C1', medical='Self', quotedPrice=450000, revenueBasis='Service')
    upgrade_req = dict(broken, templateId=templates['Nâng hạng'], operationId=op(), deal=upgrade)
    a.post('/enrollments', dict(upgrade_req, deal=dict(upgrade, fromClass='C1')), expected=400)
    new = a.post('/enrollments', upgrade_req)['id']
    assert row(new)['margin'] is None and 'B → C1' in row(new)['serviceLabel']
    assert a.get('/finance')['totals']['unpriced'] == 1
    api.check('atomic new profile; upgrade validation; missing costs are not zero')

    pending = dict(procedure='Standard', medical='Pending', revenueBasis='Unconfirmed')
    req = dict(newContact=dict(profile, phone='0900000876'), templateId=templates['A1'],
               partnerId=partner, operationId=op(), deal=pending)
    advisor.post('/enrollments', dict(req, deal=dict(pending, quotedPrice=900000)), expected=400)
    p = advisor.post('/enrollments', req)['id']
    assert overview(p)['pendingQuote'] and not row(p)['locked']
    due = dict(deal=dict(pending, medical='Self', quotedPrice=700000, revenueBasis='Referral', serviceCost=100000),
               version=row(p)['version'], referralAgreed=300000)
    a.put(f'/finance/{p}/deal', due)
    a.put(f'/finance/{p}/deal', due, expected=409)
    assert row(p)['locked'] and row(p)['margin'] == 200000
    assert overview(p)['employee'] == 'qa_direct'
    assert a.get(f'/v3/enrollments/{p}/receivable')['terms']['referral'] == 300000
    assert 'deal' not in advisor.get(f'/enrollments/{p}')
    api.check('advisor creates pending; first Finance confirmation snapshots real terms only once; stale version rejected')

    def adjust(key, amount, status=200):
        a.post(f'/v3/finance/receivables/{key}/adjustments', dict(amount=amount, version=row(key)['version'],
               operationId=op(), reasonRef='QA:ADJ-01'), expected=status)

    adjust(p, -100000)
    payment = dict(enrollmentId=p, kind='TuitionReceipt', recipient='DKHLX', method='Bank', reference='QA-TEST',
                   amount=200000, paidAt=api.NOW, operationId=op())
    a.post('/finance/payments', payment)
    assert overview(p)['tuitionRemaining'] == a.get(f'/v3/enrollments/{p}/receivable')['signedBalance'] == 400000
    a.post('/finance/payments', dict(payment, operationId=op(), amount=400001), expected=400)
    change = dict(due, deal=dict(due['deal'], medical='Center', medicalCost=150000),
                  version=row(p)['version'], reasonRef='QA:DEAL-01')
    a.put(f'/finance/{p}/deal', change)
    assert row(p)['adjustedTotal'] == 800000 and overview(p)['tuitionRemaining'] == 600000
    assert a.get(f'/v3/enrollments/{p}/receivable')['terms']['tuition'] == 700000
    api.check('V3 700k - 100k - 200k = 400k; added fee only once, original terms preserved')

    plan = dict(version=row(e)['version'], lines=[dict(dueOn='2026-12-11', amount=1000000), dict(dueOn='2027-01-10', amount=900000)])
    a.put(f'/finance/{e}/installments', plan)
    receipt = dict(payment, enrollmentId=e, amount=650000, operationId=op())
    assert a.post('/finance/payments', receipt)['id'] == a.post('/finance/payments', receipt)['id']
    assert [x['remaining'] for x in row(e)['installments']] == [350000, 900000]
    assert overview(e)['tuitionRemaining'] == 1250000 and overview(e)['installmentsRemaining'] == 2
    a.post('/finance/payments', dict(receipt, kind='TuitionRefund', amount=50000, operationId=op()))
    assert row(e)['installments'][0]['remaining'] == 400000
    adjust(e, -100000)
    assert overview(e)['scheduleNeedsReview'] and not overview(e)['overdueAmount']
    portal = student.get(f'/portal/enrollments/{e}')
    assert portal['tuitionAgreed'] == 1800000 and portal['tuitionPaid'] == 600000 and not portal['installments']
    assert not {'deal','margin','cost','referralAgreed','baseCostAgreed'}.intersection(portal)
    api.check('partial payment, refund, idempotence, stale plan suppression, portal privacy')

    adjust(e, 100000)
    a.put(f'/enrollments/{e}', dict(version=row(e)['version'], status='Cancelled', handoverStatus='NotSent'))
    assert not student.get(f'/portal/enrollments/{e}')['installments']
    v3 = a.get(f'/v3/enrollments/{e}/receivable')
    assert v3['signedBalance'] == 0 and not v3['plan'] and not v3['hasDueDates']
    assert not overview(e)['tuitionRemaining'] and overview(e)['margin'] is None
    adjust(e, 100000, 400)
    a.post('/finance/payments', dict(receipt, operationId=op()), expected=400)
    assert a.get('/leads')['total'] == before
    api.check('cancellation suppresses debt, installments and margin; direct flow creates no leads')


def browser_check():
    from playwright.sync_api import expect, sync_playwright

    with sync_playwright() as pw:
        path = os.environ.get('DKHLX_TEST_BROWSER')
        browser = pw.chromium.launch(**({'executable_path': path} if path else {'channel': 'msedge'}))
        p = browser.new_page(viewport={'width': 390, 'height': 844})
        p.set_default_timeout(8000)
        errors = []
        p.on('pageerror', lambda error: errors.append(str(error)))
        p.goto(api.BASE + '/Login')
        p.get_by_label('Tên đăng nhập').fill('admin')
        p.get_by_label('Mật khẩu').fill(api.PASS)
        p.get_by_role('button', name='Đăng nhập', exact=True).click()

        def btn(name):
            return p.get_by_role('button', name=name, exact=True)

        def field(name):
            return p.locator('dialog').locator(f'[name="{name}"]')

        p.goto(api.BASE + '/#/students')
        btn('+ Thêm học viên').click()
        field('name').fill('QA Chrome học viên')
        field('phone').fill('0900000874')
        btn('Tiếp tục').click()
        expect(p.locator('dialog .phone-matches')).to_be_visible()
        field('phone').fill('0900000994')
        expect(p.locator('dialog .phone-matches')).not_to_be_visible()
        field('consent').check()
        field('consentAt').fill('2026-01-01T09:00')
        field('consent').uncheck()
        btn('Tiếp tục').click()
        btn('Quay lại').click()
        expect(field('consent')).not_to_be_checked()
        btn('Tiếp tục').click()
        match = field('templateId').locator('option').filter(has_text='Cấp đổi / cấp mất GPLX').first
        field('templateId').select_option(value=match.get_attribute('value'))
        field('procedure').select_option('Lost')
        field('licenseClass').select_option('B')
        field('quotedPrice').fill('1500000')
        field('medical').select_option('Center')
        field('lookup').check()
        field('correction').check()
        expect(p.locator('dialog .deal-preview')).to_contain_text(re.compile(r'2[.\s]100[.\s]000'))
        field('medical').select_option('Self')
        expect(field('medicalCost')).not_to_be_visible()
        expect(p.locator('dialog .deal-preview')).to_contain_text(re.compile(r'1[.\s]900[.\s]000'))
        assert p.locator('dialog#modal[open]').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        btn('Ghi danh').click()
        expect(p.locator('#content')).to_contain_text('QA Chrome học viên')
        expect(p.locator('#content')).to_contain_text('Cấp mất')
        p.goto(api.BASE + '/#/finance')
        expect(p.locator('#content')).to_contain_text('Lãi gộp dự kiến')
        btn('QA Chrome học viên').click()
        btn('Đặt kế hoạch đóng tiền').click()
        p.locator('dialog .schedule-line input[type=date]').first.fill('2026-12-15')
        p.locator('dialog .schedule-line input[type=number]').first.fill('1000000')
        btn('+ Thêm đợt').click()
        p.locator('dialog .schedule-line input[type=date]').nth(1).fill('2026-12-20')
        expect(p.locator('dialog .deal-preview')).to_contain_text('Đã khớp')
        btn('Lưu').click()
        expect(p.locator('#content')).to_contain_text('2/2')
        btn('+ Giao dịch').click()
        field('method').select_option('Bank')
        field('amount').fill('650000')
        field('reference').fill('QA-ONLY-001')
        btn('Lưu').click()
        expect(p.locator('#content')).to_contain_text('QA-ONLY-001')
        expect(p.locator('#content')).to_contain_text(re.compile(r'1[.\s]250[.\s]000'))
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors, errors
        browser.close()
        api.check('390px Chromium: stale match and consent, Lost student, extras, installments and synthetic receipt')


if __name__ == '__main__':
    flags = {'Live__Mode': 'Disabled', 'V3__Enabled': 'true', 'V3__Modules__Finance': 'true', 'V3__Modules__Recruitment': 'true'}
    with patch.dict(os.environ, flags), tempfile.TemporaryDirectory(prefix='dkhlx-student-') as root, qa.server(Path(root)):
        checks()
        if '--browser' in sys.argv:
            browser_check()
