"""Service instances, repeat visits and add-on accounting, against disposable SQLite."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from windows_acceptance import api, server

EXCHANGE = 'Cấp đổi GPLX'
LOOKUP = 'Tra cứu GPLX'
CORRECTION = 'Cập nhật thông tin GPLX'
RENEWAL = 'Gia hạn GPLX'
FLAGS = {'Live__Mode': 'Disabled', 'V3__Enabled': 'true', 'V3__Modules__Finance': 'true',
         'V3__Modules__Recruitment': 'true', 'V3__Modules__Documents': 'true'}


def run(browser=False):
    a = api.Client()
    a.login('admin')
    t = {row['service']: row['id'] for row in a.get('/templates') if row['active']}
    assert {EXCHANGE, LOOKUP, CORRECTION, RENEWAL} <= set(t)
    cid = a.post('/contacts', {'name': 'QA lặp dịch vụ', 'phone': '0900000981'})['id']

    def case(service, **extra):
        return {'contactId': cid, 'templateId': t[service], 'operationId': str(uuid4()), **extra}

    # Older callers expressed paid add-ons in the parent deal; both representations must create one occurrence each.
    paid = case(EXCHANGE, addons={'lookup': True, 'correction': True},
                deal={'procedure': 'Exchange', 'licenseClass': 'B', 'medical': 'Unspecified',
                      'quotedPrice': 1_000_000, 'lookup': True, 'correction': True, 'revenueBasis': 'Service'})
    first = a.post('/enrollments', paid)['id']
    a.post('/enrollments', paid, expected=409)
    second = a.post('/enrollments', case(EXCHANGE, tuitionAgreed=1_100_000))['id']
    a.post('/admin/users', {'username': 'qa_scope', 'displayName': 'QA CTV', 'role': 'Advisor', 'password': api.PASS})
    advisor_id = next(u['id'] for u in a.get('/admin/users') if u['userName'] == 'qa_scope')
    third = a.post('/enrollments', case(RENEWAL, ownerId=advisor_id, tuitionAgreed=920_000, addons={'lookup': True}))['id']
    a.post('/enrollments', case('A1', addons={'lookup': True}, tuitionAgreed=100), expected=400)
    assert a.get(f'/finance/{first}')['adjustedTotal'] == 1_400_000
    assert a.get(f'/finance/{third}')['adjustedTotal'] == 920_000

    for path in (f'/enrollments/{first}', f'/v3/students/{cid}?size=1'):
        rows = a.get(path)['serviceHistory']
        assert len(rows) == len({row['instanceKey'] for row in rows}) == 6
        assert {row['enrollmentId'] for row in rows if row['service'] == EXCHANGE} == {first, second}
        assert {(row['enrollmentId'], row['service']) for row in rows if row['isAddon']} == {
            (first, LOOKUP), (first, CORRECTION), (third, LOOKUP),
        }

    advisor = api.Client()
    advisor.login('qa_scope')
    for path in (f'/enrollments/{third}', f'/v3/students/{cid}'):
        assert {row['enrollmentId'] for row in advisor.get(path)['serviceHistory']} == {third}
    advisor.get(f'/enrollments/{first}', expected=404)

    if browser:
        from playwright.sync_api import expect, sync_playwright
        with sync_playwright() as pw:
            chromium = pw.chromium.launch(executable_path=os.getenv('DKHLX_TEST_BROWSER'), args=['--no-sandbox'])
            page = chromium.new_page(viewport={'width': 1440, 'height': 950})
            page.goto(api.BASE + f'/Login?ui=react#/students/{first}')
            page.locator('#username').fill('admin')
            page.locator('#password').fill(api.PASS)
            page.get_by_role('button', name='Đăng nhập', exact=True).click()
            expect(page.get_by_role('heading', name='Dịch vụ của học viên')).to_be_visible(timeout=15000)
            section = page.get_by_role('heading', name='Dịch vụ của học viên').locator('..').locator('..')
            expect(section.get_by_role('row').filter(has_text=CORRECTION)).to_have_count(1)
            expect(section.get_by_role('row').filter(has_text=LOOKUP)).to_have_count(2)
            section.get_by_role('button', name=f'Hồ sơ #{second}', exact=True).click()
            expect(page.get_by_text('HV-' + str(second).zfill(6), exact=False)).to_be_visible()
            page.goto(api.BASE + f'/?ui=react#/hoc-vien/{cid}')
            expect(page.get_by_role('heading', name='Lịch sử dịch vụ (6)')).to_be_visible()
            page.get_by_role('button', name='+ Thêm dịch vụ', exact=True).click()
            page.locator('[name=templateId]').select_option(str(t[RENEWAL]))
            page.get_by_role('checkbox', name='Tra cứu GPLX', exact=False).check()
            page.get_by_role('checkbox', name='Cập nhật thông tin GPLX', exact=False).check()
            page.locator('[name=quotedPrice]').fill('900000')
            with page.expect_response(lambda r: r.url.endswith('/api/enrollments') and r.request.method == 'POST') as saved:
                page.get_by_role('button', name='Ghi danh', exact=True).click()
            assert saved.value.ok
            new_id = saved.value.json()['id']
            expect(page.get_by_role('heading', name='Lịch sử dịch vụ (9)')).to_be_visible()
            assert a.get(f'/enrollments/{new_id}')['contactId'] == cid
            assert a.get(f'/finance/{new_id}')['adjustedTotal'] == 900_000
            chromium.close()
    print('PASS: repeated main services; unique add-ons; correct links; validation, operation, history and no duplicate finance.')


if __name__ == '__main__':
    import sys
    with patch.dict(os.environ, FLAGS), TemporaryDirectory(prefix='dkhlx-occurrences-') as root, server(Path(root)):
        run('--browser' in sys.argv)
