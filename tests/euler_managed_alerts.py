"""Euler management API contract with loopback provider; never makes live API calls."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
import json, os, re, tempfile, threading
import windows_acceptance as qa
from euler_live_receipt import SECRET

KEY='owned-test-key-not-for-network'
URL='https://managed.daotaolaixe.ggff.net/api/intake/euler/live'
ACCOUNT=12345

@contextmanager
def provider():
    state={'alerts':{},'targets':{},'calls':[],'counter':1000,'limit':5,
           'target_error':0,'create_error':0,'read_only':set(),'secret':SECRET}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def answer(self,status=200,**data):
            packet=json.dumps(dict(code=status,**data)).encode()
            self.send_response(status)
            self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(packet)))
            self.end_headers(); self.wfile.write(packet)
        def call(self):
            if self.headers.get('X-Api-Key')!=KEY:return self.answer(401)
            state['calls'].append((self.command,self.path))
            n=int(self.headers.get('Content-Length','0'))
            data=json.loads(self.rfile.read(n) or b'{}')
            if self.path=='/accounts/me':
                return self.answer(account={'id':ACCOUNT,'max_alerts':state['limit'],'webhook_secret':state['secret']})
            root=f'/accounts/{ACCOUNT}/alerts'
            alerts=state['alerts'];targets=state['targets']
            def seed():state['counter']+=1;return state['counter']
            def alert(id):return {'id':id,'alert_creator_username':alerts[id],'read_only':id in state['read_only']}
            if self.path.startswith(root+'/list?page='):
                page=int(self.path.split('=')[-1]); ids=sorted(alerts)
                return self.answer(alerts=[alert(i) for i in ids[page*2:page*2+2]],hasMore=len(ids)>page*2+2)
            if self.path==root+'/create' and self.command=='PUT':
                if state['create_error']:return self.answer(state['create_error'])
                if data['unique_id'] in alerts.values() or len(alerts)>=state['limit']:return self.answer(409)
                aid=seed();alerts[aid]=data['unique_id'];targets[aid]=[]
                return self.answer(alert=alert(aid))
            m=re.fullmatch(re.escape(root)+r'/(\d+)/(retrieve|delete|targets/list|targets/create)',self.path)
            if not m:return self.answer(404)
            aid,action=int(m[1]),m[2]
            if aid not in alerts:return self.answer(404)
            if action=='retrieve':return self.answer(alert=alert(aid),creator={'unique_id':alerts[aid]})
            if action=='delete' and self.command=='DELETE':
                assert aid not in state['read_only']
                del alerts[aid];del targets[aid];return self.answer()
            if action=='targets/list':return self.answer(targets=targets[aid])
            if action=='targets/create' and self.command=='PUT':
                if state['target_error']:return self.answer(state['target_error'])
                obj={'id':seed(),'url':data['url']};targets[aid].append(obj);return self.answer(target=obj)
            return self.answer(405)
        do_GET=call;do_PUT=call;do_DELETE=call
    listener=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    th=threading.Thread(target=listener.serve_forever,daemon=True);th.start()
    try: yield state,'http://127.0.0.1:'+str(listener.server_port)
    finally:listener.shutdown();listener.server_close();th.join()

def run():
  with tempfile.TemporaryDirectory() as t, provider() as (p,base):
    env={'EulerAlerts__TestBaseUrl':base,'EulerAlerts__Manage':'true','EulerAlerts__ApiKey':KEY,
         'EulerWebhook__Enabled':'true','EulerWebhook__AutoConnect':'true','EulerWebhook__Secret':SECRET}
    p['alerts'][10]='dashboard_read';p['targets'][10]=[];p['read_only'].add(10)
    p['alerts'][11]='legacy_script';p['targets'][11]=[{'id':21,'url':URL}]
    def add(a,handle):
        return a.post('/live/channels',{'channelExternalId':handle,'username':handle,'displayName':handle})
    def sync(a,id,**kw):return a.post(f'/live/channels/{id}/euler-alert',{},**kw)
    def remove(a,id,status=204):return a.request(f'/api/live/channels/{id}','DELETE',expected=status)
    with patch.dict(os.environ,env), qa.server(Path(t)):
        a=qa.api.Client();a.login('admin')
        p['secret']='different-secret-on-account';wrong=add(a,'wrong_key');assert not wrong['eulerAlert']['ready'] and len(p['alerts'])==2
        p['secret']=SECRET
        fresh=add(a,'new_channel'); assert fresh['eulerAlert']['ready'] and len(p['alerts'])==3
        aid=next(i for i,h in p['alerts'].items() if h=='new_channel')
        assert p['targets'][aid][0]['url']==URL
        once=len([x for x in p['calls'] if x[0]=='PUT'])
        assert sync(a,fresh['id'])['state']=='ready'
        assert len([x for x in p['calls'] if x[0]=='PUT'])==once
        sync(a,fresh['id'],expected=400,csrf=False)
        a.post('/admin/users',{'username':'alerts_advisor','displayName':'Alerts Advisor','role':'Advisor','password':qa.api.PASS})
        b=qa.api.Client();b.login('alerts_advisor');sync(b,fresh['id'],expected=403)
        p['targets'][aid].append({'id':99,'url':'https://manual.example/'})
        remove(a,fresh['id'],409); assert aid in p['alerts']
        p['targets'][aid].pop()
        ro=add(a,'dashboard_read'); assert ro['eulerAlert']['state']=='error'
        assert 'read-only' in ro['eulerAlert']['message']; remove(a,ro['id']); assert 10 in p['alerts']
        legacy=add(a,'legacy_script'); assert legacy['eulerAlert']['state']=='external'
        remove(a,legacy['id']); assert 11 in p['alerts']
        p['target_error']=429
        pending=add(a,'partial_alert'); assert not pending['eulerAlert']['ready'] and pending['eulerAlert']['owned']
        assert list(p['alerts'].values()).count('partial_alert')==1
        p['target_error']=0
        assert sync(a,pending['id'])['state']=='ready'
        assert list(p['alerts'].values()).count('partial_alert')==1
        p['limit']=4
        full=add(a,'quota_channel')
        assert 'hết suất' in full['eulerAlert']['message'] and 'quota_channel' not in p['alerts'].values()
        p['limit']=5
        p['create_error']=503
        unsure=add(a,'uncertain_channel')
        assert not unsure['eulerAlert']['ready']
        calls=len([x for x in p['calls'] if x==('PUT',f'/accounts/{ACCOUNT}/alerts/create')])
        p['create_error']=0
        assert sync(a,unsure['id'])['state']=='error'
        assert len([x for x in p['calls'] if x==('PUT',f'/accounts/{ACCOUNT}/alerts/create')])==calls
        remove(a,unsure['id'],409)
    with patch.dict(os.environ,env), qa.server(Path(t)):
        a=qa.api.Client();a.login('admin')
        assert next(x for x in a.get('/live/channels') if x['id']==fresh['id'])['eulerAlert']['owned']
        remove(a,fresh['id']);assert aid not in p['alerts']
        assert 10 in p['alerts'] and 11 in p['alerts']
        assert fresh['id'] not in [x['id'] for x in a.get('/live/channels')]
        secretfile=Path(t)/'data/euler-alerts.v1.json'
        assert KEY not in secretfile.read_text() and SECRET not in secretfile.read_text()
    qa.api.check('provider contract, pagination, create/target, retry, quota, no auth leaks, ownership, external/read-only, shared target, verified deletion after restart')

def browser():
    from playwright.sync_api import sync_playwright, expect
    with tempfile.TemporaryDirectory() as t, provider() as (remote,base), patch.dict(os.environ,{
        'EulerAlerts__TestBaseUrl':base,'EulerAlerts__Manage':'true','EulerAlerts__ApiKey':KEY,
        'EulerWebhook__Enabled':'true','EulerWebhook__AutoConnect':'true','EulerWebhook__Secret':SECRET,
        'Live__Mode':'Sandbox','Live__OwnerUsername':'admin'
    }), qa.server(Path(t)), sync_playwright() as pw:
        chrome=pw.chromium.launch(executable_path=os.environ.get('DKHLX_CHROMIUM'))
        page=chrome.new_page(viewport={'width':1280,'height':850})
        page.goto(qa.api.BASE+'/Login?ui=razor')
        page.get_by_label('Tên đăng nhập').fill('admin')
        page.get_by_label('Mật khẩu').fill(qa.api.PASS)
        page.get_by_role('button',name='Đăng nhập',exact=True).click()
        page.wait_for_url(lambda u: u in (qa.api.BASE+'/', qa.api.BASE+'/?ui=razor'))
        page.goto(qa.api.BASE+'/?ui=razor#/live')
        page.get_by_role('button',name='Thêm kênh',exact=True).click()
        page.get_by_label('ID kênh ổn định').fill('kenh_browser_euler')
        page.get_by_label('Username',exact=True).fill('kenh_browser_euler')
        page.get_by_label('Tên hiển thị').fill('Kênh thử Euler')
        page.get_by_role('button',name='Lưu',exact=True).click()
        row=page.get_by_role('row').filter(has_text='Kênh thử Euler')
        expect(row.get_by_text('Alert và webhook đã đồng bộ.')).to_be_visible()
        assert len(remote['alerts'])==1 and list(remote['alerts'].values())==['kenh_browser_euler']
        row.get_by_role('button',name='Xóa kết nối',exact=True).click()
        page.locator("#business-confirmation-accept").click()
        expect(row).to_have_count(0)
        assert not remote['alerts']
        chrome.close()
    qa.api.check('browser Add creates provider Alert and Target; Delete removes exactly the owned Alert')

if __name__=='__main__':
    import sys
    (browser if '--browser' in sys.argv else run)()
