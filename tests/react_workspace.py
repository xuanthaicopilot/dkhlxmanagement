"""End-to-end navigation matrix on a disposable local Release host. Never accepts an external URL."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
import os, re, time, uuid

from playwright.sync_api import sync_playwright, expect

import windows_acceptance as qa
from bug_reports import payload
from react_leads import sign_in

api = qa.api
ROLES = ['admin', 'advisor', 'coordinator', 'finance', 'partner', 'student']
MODULES = ['Recruitment', 'Documents', 'Operations', 'Finance', 'Exams', 'Reporting']
FEATURES = {f'V3__Modules__{module}': 'true' for module in MODULES}
FEATURES.update(V3__Enabled='true', OfficeAutomation__Enabled='false',
                Live__Mode='Sandbox', Live__OwnerUsername='admin')


def seed():
    a = api.Client()
    a.login('admin')
    now = datetime.now(timezone.utc)
    partner = a.post('/partners', dict(name='QA Đối tác', active=True))['id']

    def user(role, **extra):
        return a.post('/admin/users', dict(username=role.lower(), displayName='QA '+role,
                      password=api.PASS, role=role, **extra))['id']

    advisor = user('Advisor')
    user('Coordinator')
    user('Finance')
    user('Partner', partnerId=partner)
    course = a.post('/courses', dict(name='QA • A1', service='A1', partnerId=partner,
                    capacity=5, startAt=now.isoformat(), active=True))['id']
    a.post('/sessions', dict(courseId=course, title='QA Buổi học',
                     startAt=(now-timedelta(minutes=1)).isoformat(),
                     endAt=(now+timedelta(minutes=59)).isoformat()))
    lead = a.post('/leads', dict(name='QA Ghi danh', phone='0900099810', service='A1', source='QA',
                  ownerId=advisor, consent=True, consentChannel='Website', consentAt=now.isoformat(),
                  consentEvidence='QA DEMO'))
    user('Student', contactId=lead['contactId'])
    a.post('/leads', dict(name='QA Tiềm năng', phone='0900099811', service='A1', source='QA', ownerId=advisor))
    template = next(x for x in a.get('/templates') if x['service']=='A1' and x['active'])
    enrollment = a.post('/enrollments', dict(leadId=lead['id'], templateId=template['id'],
                        partnerId=partner, courseId=course, tuitionAgreed=1250000, referralAgreed=200000))['id']
    before = api.confirm_documents(a, enrollment)
    a.put('/enrollments/'+str(enrollment), dict(partnerId=partner, courseId=course, status='Active',
          handoverStatus='Sent', handoverEvidence='QA bàn giao', version=before['version']))
    a.post('/finance/payments', dict(enrollmentId=enrollment, kind='TuitionReceipt', recipient='DKHLX',
           method='Bank', amount=250000, paidAt=now.isoformat(), operationId=str(uuid.uuid4()), reference='QA-TEST-ING'))
    a.post('/exam-rounds', dict(service='A1', partnerId=partner, title='QA Đợt',
           startsAt=(now+timedelta(days=1)).isoformat(), location='QA thi'))
    a.post('/bug-reports', payload(), expected=201)
    channel = a.post('/live/channels', dict(channelExternalId='qa-host', username='qa_host',
                     displayName='QA lớp học'))['id']
    a.put('/live/channels/'+str(channel), dict(enabled=True))
    a.post('/live/import', dict(clientChannelId=channel, externalRoomId='qa-room',
           startedAt=(now-timedelta(minutes=3)).isoformat(),
           events=[dict(sourceEventId='g7-1', externalUserId='123456789', username='qa_dummy',
                        displayName='QA Tư vấn', kind='Comment', content='Hỏi về lớp A1',
                        occurredAt=now.isoformat(), origin='QA')]))
    for _ in range(50):
        live = a.get('/live/sessions/1')
        if live['pending'] == 0:
            break
        time.sleep(.2)
    assert live['comments'] == 1
    assert a.get('/finance')['rows'][0]['tuitionRemaining'] == 1000000
    api.check('Synthetic LIVE + enrollment, partner, class, payment and ticket fixtures')
    return a


def assert_screen(p, route):
    el = p.locator('[data-react-route="'+route+'"]')
    expect(el).to_have_count(1)
    expect(el.locator(':scope > *').first).to_be_visible()
    p.wait_for_load_state('networkidle')
    expect(el.locator('[aria-busy=true]')).to_have_count(0)
    expect(el).not_to_contain_text(re.compile(r'Đang (tải|mở giao diện)', re.I))
    expect(p.locator('#content > *')).to_have_count(1)
    expect(p.locator('button[aria-current="page"]')).to_have_count(1)
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'Horizontal overflow: '+route
    assert el.inner_text().strip() and 'Không thể hiển thị màn hình' not in el.inner_text(), route
    assert not [t for t in el.locator('[role=alert]:visible').all_inner_texts() if t.strip()], route
    assert parse_qs(urlsplit(p.url).query).get("ui") in (None, ["react"]), route
    expect(el.get_by_role("button", name="Về giao diện cũ", exact=True)).to_have_count(0)
    return el


def tour(admin):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('DKHLX_TEST_BROWSER'), args=['--no-sandbox'])
        print('Chromium', browser.version, flush=True)
        covered = set()
        errors, writes, blocked, failures = [], [], [], []
        for role in ROLES:
            p = browser.new_page(viewport={'width': 1440, 'height': 900}, locale='vi-VN')
            p.set_default_timeout(6000)
            p.on('pageerror', lambda err: errors.append(type(err).__name__))
            p.on('console', lambda msg: errors.append('CSP') if 'Security Policy' in msg.text else None)
            p.on('response', lambda r: failures.append((r.status, urlsplit(r.url).path))
                 if r.status >= 400 and '/api/' in r.url else None)

            def local_only(route):
                req = route.request
                if not req.url.startswith(api.BASE+'/'):
                    blocked.append(req.resource_type)
                    return route.abort()
                if '/api/' in req.url and req.method != 'GET':
                    writes.append((req.method, urlsplit(req.url).path))
                    return route.abort()
                route.continue_()

            p.route('**/*', local_only)
            sign_in(p, role)
            p.wait_for_load_state('networkidle')
            default_key = p.locator('#navigation [aria-current=page]').get_attribute('data-view')
            assert_screen(p, default_key)
            assert 'ui' not in parse_qs(urlsplit(p.url).query)
            p.goto(api.BASE+'/?ui=razor#/'+default_key)
            p.wait_for_load_state('networkidle')
            legacy = p.locator('#navigation [data-view]').evaluate_all('nodes=>nodes.map(x=>x.dataset.view)')
            assert not p.locator('[data-react-route]').count()
            p.goto(api.BASE+'/#/'+legacy[0])
            assert_screen(p, legacy[0])
            keys = p.locator('#navigation [data-view]').evaluate_all('nodes=>nodes.map(x=>x.dataset.view)')
            assert keys == legacy
            print(role, len(keys), 'authorized menu entries', flush=True)
            for key in keys:
                print(role, key, flush=True)
                p.locator('#navigation [data-view="'+key+'"]').press('Enter')
                assert_screen(p, key)
                assert p.url.endswith('#/'+key)
                if key not in covered:
                    p.set_viewport_size({'width':390, 'height':844})
                    p.wait_for_timeout(140)
                    assert p.evaluate('document.documentElement.scrollWidth<=390'), '390px: '+key
                    p.set_viewport_size({'width':1440, 'height':900})
                    covered.add(key)
                assert not (errors or blocked or failures or writes), (role,key,errors,blocked,failures,writes)
            api.check(role+' authorized menu equals Razor; one owner per route, no errors or writes')
            if role == 'admin':
                for key in ['leads','contacts','students','finance','live','exams','hoc-vien','bug-reports']:
                    p.goto(api.BASE+'/#/'+key+'/1')
                    el = assert_screen(p, key)
                    assert p.url.endswith('#/'+key+'/1')
                    assert not (errors or failures or writes), (key, errors, failures, writes)
                    if key == 'finance':
                        assert '1.000.000' in el.inner_text().replace('\u00a0','.')
                api.check('Admin deep links incl finance balance and LIVE on synthetic records')
                p.goto(api.BASE+'/#/dashboard')
                assert_screen(p, 'dashboard')
                p.locator('#navigation [data-view=tasks]').click()
                assert_screen(p, 'tasks')
                p.go_back()
                assert_screen(p, 'dashboard')
                p.go_forward()
                assert_screen(p, 'tasks')
                p.reload()
                assert_screen(p, 'tasks')
                api.check('Browser Back/Forward and refresh across React screens')
                # Fresh shell, delayed chunk. Finishing the old import must not take
                # ownership from the next page, nor mount any stale form or poller.
                late = []
                p.route('**/lead-ui/assets/g5-*.js', lambda r: late.append(r), times=1)
                p.goto(api.BASE+'/?ui=react&probe=late#/finance/1')
                for _ in range(80):
                    if late:
                        break
                    p.wait_for_timeout(50)
                assert late
                p.locator('#navigation [data-view=guide]').click()
                late[0].continue_()
                assert_screen(p, 'guide')
                assert p.url.endswith('#/guide') and not p.locator('.g5').count()
                api.check('Injected delayed finance module cannot overwrite a newer screen')
                p.route('**/lead-ui/assets/g6-*.js', lambda r:r.fulfill(status=503), times=1)
                p.goto(api.BASE+'/?probe=missing#/users')
                expect(p).to_have_url(re.compile(r'ui=razor.*#/users$'))
                expect(p.locator('#notice')).to_contain_text('giao diện cũ')
                expect(p.locator('#content table')).to_be_visible()
                assert not p.locator('[data-react-route]').count()
                api.check('Injected missing domain JS switches to Razor, same route')
                assert admin.get('/finance')['rows'][0]['tuitionRemaining'] == 1000000
            if role in ('partner','student'):
                p.goto(api.BASE+'/?ui=react#/portal/1')
                el = assert_screen(p, 'portal')
                assert 'QA Ghi danh' in el.inner_text()
                if role == 'partner':
                    assert 'QA-TEST-ING' not in el.inner_text()
                assert '200.000' not in el.inner_text()
                p.goto(api.BASE+'/?ui=react#/finance/1')
                p.wait_for_load_state('networkidle')
                expect(p).to_have_url(re.compile(r'#\/portal$'))
                expect(p.locator('#content')).to_contain_text('QA Ghi danh')
                assert 'QA-TEST-ING' not in p.locator('#content').inner_text()
                assert not p.locator('[data-react-route=finance]').count()
                api.check(role+' portal deep link; no referral amount or finance screen')
            p.close()
        assert len(covered) == 38, sorted(covered)
        assert not (errors or blocked or failures or writes), (errors, blocked, failures, writes)
        api.check('38 unique menu screens at 390px plus desktop; no external requests or mutations')
        browser.close()


if __name__ == '__main__':
    with TemporaryDirectory(prefix='dkhlx-g7-') as tmp, patch.dict(os.environ, FEATURES), qa.server(Path(tmp)):
        tour(seed())
