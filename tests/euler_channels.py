"""Admin channel setup, durable opt-in and archival, entirely synthetic."""
from pathlib import Path
from unittest.mock import patch
import json
import os
import tempfile

import windows_acceptance as qa
from euler_live_receipt import SECRET, request

ENV={'EulerWebhook__Enabled':'true','EulerWebhook__AutoConnect':'true','EulerWebhook__Secret':SECRET,
     'Live__Mode':'Sandbox','Live__OwnerUsername':'admin','EulerWebhook__Channels':'kenh_old'}
def run(folder):
    path=folder/'data/euler-channels.v1.json'
    def make(a,handle,identifier=None):
        return a.post('/live/channels',{'channelExternalId':identifier or handle,'username':handle,'displayName':handle})['id']
    def listing(a):return {r['id']:r for r in a.get('/live/channels')}
    with qa.server(folder):
        a=qa.api.Client();a.login('admin')
        # Old environment list has no authority in the dynamic release.
        one=make(a,'kenh_old')
        two=make(a,'kenh_new')
        a.post('/live/channels',{'channelExternalId':'another','username':'KENH_NEW','displayName':'Duplicate'},expected=409)
        for id in (one,two):
            assert not listing(a)[id]['eulerAuto']
            a.put(f'/live/channels/{id}/euler',{'enabled':True},expected=400)
            a.put(f'/live/channels/{id}',{'enabled':True})
        event={'previousState':0,'newState':1,'data':{'unique_id':'kenh_old','room_info':{'id':'123456789','is_live':True}}}
        assert request(json.dumps(event).encode())['action']=='channel_not_allowed'
        a.post('/admin/users',{'username':'channels_advisor','displayName':'Advisor','role':'Advisor','password':qa.api.PASS})
        b=qa.api.Client();b.login('channels_advisor')
        b.put(f'/live/channels/{one}/euler',{'enabled':True},expected=403)
        a.put(f'/live/channels/{one}/euler',{'enabled':True},csrf=False,expected=400)
        for id in (one,two):
            a.put(f'/live/channels/{id}/euler',{'enabled':True})
        assert all(listing(a)[id]['eulerAuto'] for id in (one,two))
        a.put(f'/live/channels/{two}/details',{'username':'kenh_old','displayName':'Duplicate'},expected=409)
        a.put(f'/live/channels/{two}/details',{'username':'kenh_new_edited','displayName':'Mới'})
        assert not listing(a)[two]['eulerAuto'] and listing(a)[two]['channelExternalId']=='kenh_new'
        a.put(f'/live/channels/{two}/euler',{'enabled':True})
        assert path.is_file()
    with qa.server(folder):
        a=qa.api.Client();a.login('admin')
        assert all(listing(a)[id]['eulerAuto'] for id in (one,two))
        a.request(f'/api/live/channels/{one}','DELETE',expected=204)
        assert one not in listing(a) and listing(a)[two]['eulerAuto']
        assert make(a,'kenh_old')==one
        assert not listing(a)[one]['eulerAuto']
        a.put(f'/live/channels/{two}/euler',{'enabled':False})
        assert not listing(a)[two]['eulerAuto']
    path.write_text('{"Version":99,"Channels":{}}')
    with qa.server(folder):
        a=qa.api.Client();a.login('admin')
        assert all(not r['eulerPolicyAvailable'] and not r['eulerAuto'] for r in a.get('/live/channels'))
        a.put(f'/live/channels/{two}/euler',{'enabled':True},expected=409)
    qa.api.check('channel add/edit/toggle/archive, Admin + CSRF, legacy env ignored, restart persistence, corrupt config fails closed')

def browser(folder):
    from playwright.sync_api import sync_playwright, expect
    with qa.server(folder), sync_playwright() as pw:
        chrome=pw.chromium.launch(executable_path=os.environ.get("DKHLX_CHROMIUM"))
        page=chrome.new_page(viewport={'width':1280,'height':850})
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(qa.api.BASE+'/Login?ui=razor')
        page.get_by_label('Tên đăng nhập').fill('admin')
        page.get_by_label('Mật khẩu').fill(qa.api.PASS)
        page.get_by_role('button',name='Đăng nhập',exact=True).click()
        page.wait_for_url(lambda u: u in (qa.api.BASE+'/', qa.api.BASE+'/?ui=razor'))
        page.goto(qa.api.BASE+'/?ui=razor#/live')
        page.get_by_role('button',name='Thêm kênh',exact=True).click()
        page.get_by_label('ID kênh ổn định').fill('kenh_ui')
        page.get_by_label('Username',exact=True).fill('kenh_ui')
        page.get_by_label('Tên hiển thị').fill('Kênh thử')
        page.get_by_role('button',name='Lưu',exact=True).click()
        page.get_by_role('button',name='Cho phép nhận',exact=True).click()
        page.get_by_role('button',name='Bật tự kết nối',exact=True).click()
        expect(page.get_by_role('button',name='Tắt tự kết nối',exact=True)).to_be_visible()
        page.get_by_role('button',name='Sửa kênh',exact=True).click()
        page.get_by_label('Tên hiển thị').fill('Kênh đã đổi tên')
        page.get_by_role('button',name='Lưu',exact=True).click()
        expect(page.get_by_text('Kênh đã đổi tên',exact=True)).to_be_visible()
        expect(page.get_by_role('button',name='Tắt tự kết nối',exact=True)).to_be_visible()
        page.get_by_role('button',name='Xóa kết nối',exact=True).click()
        page.locator("#business-confirmation-accept").click()
        expect(page.get_by_text('Kênh đã đổi tên',exact=True)).to_have_count(0)
        assert not errors,errors
        chrome.close()
    qa.api.check('real browser add/edit/enable/archive controls, name edit retains opt-in')

if __name__=='__main__':
    import sys
    with tempfile.TemporaryDirectory() as d, patch.dict(os.environ,ENV):
        (browser if '--browser' in sys.argv else run)(Path(d))
