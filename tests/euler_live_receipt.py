"""Synthetic Euler webhook receipt test; does not contact Euler or TikTok."""
from pathlib import Path
from unittest.mock import patch
from contextlib import closing
import hashlib
import hmac
import json
import os
import sqlite3
import sys
import tempfile
import urllib.error
import urllib.request

import windows_acceptance as qa

SECRET = "synthetic-euler-receipt-only"
PATH = "/api/intake/euler/live"

def request(payload=b'{}', expected=200, *, key=SECRET, sign=True, content_type='application/json',
            endpoint=PATH, method='POST'):
    sig = hmac.new(key.encode(), payload, hashlib.sha256).hexdigest()
    headers = {'content-type':content_type}
    if sign:
        headers['x-webhook-signature'] = sig
    req = urllib.request.Request(qa.api.BASE + endpoint,
        data=payload if method=='POST' else None, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            code, data = r.status, r.read()
    except urllib.error.HTTPError as e:
        code, data = e.code, e.read()
    assert code == expected, (code, expected, data[:100])
    return json.loads(data) if data else None

def run():
    with tempfile.TemporaryDirectory() as t, patch.dict(os.environ, {'EulerWebhook__Enabled':'false'}), qa.server(Path(t)):
        request(expected=404)
        qa.api.Client().get('/admin/live/euler-receipt',expected=404)
    qa.api.check('Euler routes are absent by default')

    with tempfile.TemporaryDirectory() as t, patch.dict(os.environ, {
         'EulerWebhook__Enabled':'true','EulerWebhook__Secret':'DKHLX-DEMO-ONLY-local-2026'
    }), qa.server(Path(t)):
        request(expected=503)
        a=qa.api.Client(); a.login('admin')
        assert a.get('/admin/live/euler-receipt')['configured'] is False
    qa.api.check('test/default secret fails closed')

    with tempfile.TemporaryDirectory() as t, patch.dict(os.environ, {
         'EulerWebhook__Enabled':'true','EulerWebhook__Secret':SECRET,'Live__Mode':'Disabled'
    }), qa.server(Path(t)):
        a=qa.api.Client(); a.login('admin')
        qa.api.Client().get('/admin/live/euler-receipt',expected=401)
        a.post('/admin/users',{'username':'receipt_advisor','displayName':'Test Advisor','role':'Advisor','password':qa.api.PASS})
        advisor=qa.api.Client(); advisor.login('receipt_advisor')
        advisor.get('/admin/live/euler-receipt',expected=403)
        before=a.get('/admin/live/euler-receipt')
        assert before['receipt'] is None and before['diagnostics'] is None
        request(expected=401,sign=False)
        assert a.get('/admin/live/euler-receipt')['rejection']['code']=='signature_missing_or_malformed'
        request(expected=401,key='different-synthetic-secret')
        assert a.get('/admin/live/euler-receipt')['rejection']['code']=='signature_mismatch'
        request(expected=415,content_type='text/plain')
        request(b' '*65537,expected=413)
        request(b'[]',expected=400)
        request(b'{',expected=400)
        payload=' { "event":"LIVE_TEST", "creator":{ "name":"Tên không lưu", "room_id":"123456" }, "records":[{"name":"absent"}] } '.encode()
        assert request(payload)['status']=='verified_capture'
        assert request(payload)['status']=='verified_capture'
        receipt=a.get('/admin/live/euler-receipt')['receipt']
        assert receipt['fields']==['event (String)','creator (Object)','creator.name (String)','creator.room_id (String)','records (Array)']
        assert 'Tên không lưu' not in str(receipt) and '123456' not in str(receipt)
        with closing(sqlite3.connect(Path(t)/'data/dkhlx.db')) as db:
            for table in ('LiveSessions','LiveInteractions','Leads'):
                assert db.execute('SELECT COUNT(*) FROM '+table).fetchone()==(0,), table
            assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
    qa.api.check('authenticated diagnostics; correct raw HMAC, hard limits, no retained values or data writes')

    with tempfile.TemporaryDirectory() as t, patch.dict(os.environ, {
         'EulerWebhook__Enabled':'true','EulerWebhook__Secret':SECRET,'Live__Mode':'Disabled'
    }), qa.server(Path(t), environment='Production'):
        assert request()['status']=='verified_capture'
        for _ in range(59):
            request(expected=401,sign=False)
        request(expected=429,sign=False)
    qa.api.check('Production config works without enabling intake; endpoint rate limited')

def compare_receipts():
    with tempfile.TemporaryDirectory() as t, patch.dict(os.environ, {
        'EulerWebhook__Enabled':'true','EulerWebhook__Secret':SECRET,'EulerWebhook__AutoConnect':'true',
        'EulerWebhook__CompareReceipts':'true','Live__Mode':'Sandbox','Live__OwnerUsername':'admin'
    }), qa.server(Path(t)):
        a=qa.api.Client(); a.login('admin')
        assert a.get('/admin/live/euler-receipt')['diagnostics']==[]
        qa.api.Client().get('/admin/live/euler-receipt',expected=401)
        a.post('/admin/users',{'username':'diag_advisor','displayName':'Advisor','role':'Advisor','password':qa.api.PASS})
        advisor=qa.api.Client(); advisor.login('diag_advisor')
        advisor.get('/admin/live/euler-receipt',expected=403)
        sample={'previousState':0,'newState':1,'newStateLabel':'LIVE',
            'data':{'unique_id':'synthetic_unique','room_info':{
                    'id':'7999000111123','is_live':True,'_note':'sample non-retained text'},
                'user':{'unique_id':'synthetic_unique'},'raw':{'_note':None}}}
        payload=json.dumps(sample).encode()
        request(payload,expected=401,key='invalid-key')
        assert a.get('/admin/live/euler-receipt')['diagnostics']==[]
        assert request(payload)=={'status':'verified_capture','action':'test_ignored'}
        history=a.get('/admin/live/euler-receipt')['diagnostics']
        assert len(history)==1
        one=history[0]
        assert one['action']=='test_ignored'
        assert one['signals']=={'previousState':0,'newState':1,'previousLabel':'missing','newLabel':'live_label',
            'isLive':True,'validRoom':True,'validHandle':True,'creatorMatches':True,'rootNote':'missing',
            'dataNote':'missing','roomNote':'test_word','userNote':'missing','rawNote':'non_text'}
        assert not any(v in json.dumps(history) for v in ('7999000111123','synthetic_unique','non-retained'))
        sample['data']['room_info']['_note']='private descriptive non-marker words'
        sample['data']['room_info']['is_live']=False
        sample['previousState']=1
        sample['newState']=0
        for _ in range(12):
            assert request(json.dumps(sample).encode())['action']=='test_ignored'
        history=a.get('/admin/live/euler-receipt')['diagnostics']
        assert len(history)==12 and all(x['signals']['roomNote']=='other_text' for x in history)
        assert not a.get('/live/sessions')
    qa.api.check('opt-in signed Test/LIVE comparison is bounded, admin-only and does not change routing')


def browser():
    from playwright.sync_api import sync_playwright, expect
    with tempfile.TemporaryDirectory() as t, patch.dict(os.environ, {
        'EulerWebhook__Enabled':'true','EulerWebhook__Secret':SECRET
    }), qa.server(Path(t)), sync_playwright() as pw:
        chromium=pw.chromium.launch(executable_path=os.environ.get('DKHLX_CHROMIUM'))
        page=chromium.new_page(viewport={'width':390,'height':840})
        errors=[]
        page.on('pageerror', lambda e:errors.append(str(e)))
        page.goto(qa.api.BASE+'/Login')
        page.get_by_label('Tên đăng nhập').fill('admin')
        page.get_by_label('Mật khẩu').fill(qa.api.PASS)
        page.get_by_role('button',name='Đăng nhập',exact=True).click()
        page.wait_for_url(qa.api.BASE+'/')
        page.goto(qa.api.BASE+'/#/live')
        expect(page.get_by_text('Euler Stream · Chỉ nhận tín hiệu',exact=True)).to_be_visible()
        check=page.get_by_role('button',name='Kiểm tra tín hiệu Euler',exact=True)
        check.click()
        expect(page.get_by_text('Chưa nhận tín hiệu có chữ ký hợp lệ.',exact=True)).to_be_visible()
        request(expected=401,key='another-key-synthetic')
        check.click()
        expect(page.get_by_text('Chữ ký không khớp Webhook Secret',exact=False)).to_be_visible()
        request(b'{"creator":{"room":"private-room-value"},"event":"test"}')
        check.click()
        expect(page.get_by_text('Đã xác thực chữ ký lúc',exact=False)).to_be_visible()
        expect(page.get_by_text('creator.room (String)',exact=False)).to_be_visible()
        expect(page.get_by_text('private-room-value',exact=False)).to_have_count(0)
        assert not errors,errors
        chromium.close()
    qa.api.check('mobile Chromium shows rejected and verified delivery, no payload values')

if __name__=='__main__':
    if '--browser' in sys.argv:
        browser()
    else:
        run()
        compare_receipts()
