"""End-to-end API → real local Node state machine → SQLite; no remote API calls."""
from pathlib import Path
from unittest.mock import patch
import json
import os
import tempfile
import windows_acceptance as qa
from direct_live_acceptance import poll, check_sandbox_flow
from euler_live_receipt import request, SECRET

ROOT=qa.api.ROOT
WORKER=r"""
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
if (process.argv[2] === '--verify-room') {
  const rooms=JSON.parse(readFileSync(new URL('fake-room-status.json', import.meta.url),'utf8'));
  process.stdout.write((rooms[process.argv[4]] ?? 'unknown') + '\n');
  process.exitCode = 0;
  // Do not run the collector in probe mode.
  process.stdin.destroy();
}
import {createWorker} from 'WORKER_URI';
const rooms=new Map();
const worker=createWorker({connectFactory:async(uid,h)=>{
  const room=rooms.get(uid);
  const t=setTimeout(()=>h.onChat({msgId:room,comment:'Cho em hỏi học phí bằng B số tự động',
    user:{userId:'555666777',uniqueId:'demo_viewer'},createTime:Date.now(),roomId:room}),120);
  return {roomId:room, startTime:Math.floor(Date.now()/1000),disconnect:async()=>{clearTimeout(t);h.onDisconnected();}};
}});
if (process.argv[2] !== '--verify-room') for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const m=JSON.parse(line);
  if(m.cmd==='stop')break;
  if(m.cmd==='connect'){
    rooms.set(m.uniqueId,m.expectedRoom||'7999000111122');
    void worker.handleCommand(m);
  }else await worker.handleCommand(m);
}
await worker.stopAll();
"""

def run(folder):
    script=folder/'fake-adapter.mjs'
    script.write_text(WORKER.replace('WORKER_URI',(ROOT/'live-worker/index.mjs').as_uri()),encoding='utf-8')
    proof=folder/'fake-room-status.json'
    proof.write_text('{}')
    with patch.dict(os.environ, {'EulerWebhook__Enabled':'true','EulerWebhook__Secret':SECRET,
           'EulerWebhook__AutoConnect':'true','EulerWebhook__VerifyNotedEvents':'true',
           'Live__Mode':'Sandbox','Live__OwnerUsername':'admin','Live__WorkerScript':str(script)}), qa.server(folder):
        admin=qa.api.Client();admin.login('admin')
        for who in ('euler_demo','euler_second'):
            r=admin.post('/live/channels',{'channelExternalId':who,'username':who,'displayName':who})
            admin.put(f'/live/channels/{r["id"]}',{'enabled':True})
            admin.put(f'/live/channels/{r["id"]}/euler',{'enabled':True})
        def event(on,room,who='euler_demo',*,note=False,transition=True,key=SECRET,http=200):
            data={'unique_id':who,'room_info':{'is_live':on,'id':room},'user':{'unique_id':who}}
            if note: data['room_info']['_note']='Test fixture'
            p={'previousState':(0 if on else 1) if transition else int(on),'newState':int(on),'data':data}
            r=request(json.dumps(p).encode(),http,key=key)
            return r and r['action']
        def sessions():return admin.get('/live/sessions')
        def row(room):return next((s for s in sessions() if s['externalRoomId']==room),{})
        one,two='7999000111123','7999000111124'
        assert event(True,one,note=True)=='test_ignored'
        assert event(True,one,transition=False)=='event_unrecognized'
        assert event(True,one,who='foreign_channel')=='channel_not_enabled'
        event(True,one,key='not-the-this-test-key',http=401)
        assert not sessions()
        assert event(True,one)=='start_requested'
        assert event(True,one)=='already_active'
        assert event(True,two,'euler_second')=='start_requested'
        poll(lambda:row(one).get('comments')==1 and row(two).get('comments')==1)
        assert event(False,one,'euler_second')=='stop_no_match'
        assert event(False,'0')=='stop_room_missing'
        assert not row(one)['endedAt'] and not row(two)['endedAt']
        assert event(False,one)=='stop_requested'
        assert event(False,one)=='stop_no_match'
        assert event(True,one)=='already_ended'
        assert row(one)['endedAt'] and not row(two)['endedAt']
        assert event(False,two,'euler_second')=='stop_requested'
        assert row(two)['endedAt']
        assert len(sessions())==2
        first=next(x for x in admin.get('/live/channels') if x['username']=='euler_demo')
        admin.put(f'/live/channels/{first["id"]}/details',{'username':'another_account','displayName':'Không đổi'},expected=409)
        admin.put(f'/live/channels/{first["id"]}/details',{'username':'euler_demo','displayName':'Tên mới'})
        assert row(one)['channelName']=='Tên mới' and row(one)['comments']==1
        blocked='7999000111130'
        assert event(False,blocked)=='stop_no_match'
        assert event(True,blocked)=='already_ended'
        r=admin.post('/live/connect',{'uniqueId':'euler_demo'})
        assert r.get('channelId')
        poll(lambda:row('7999000111122').get('comments')==1)
        assert event(False,'7999000111122')=='stop_no_match'
        assert not row('7999000111122')['endedAt']
        admin.post('/live/disconnect',{'uniqueId':'euler_demo'})
        poll(lambda: all(s['status']=='idle' for s in admin.get('/live/direct-status')['channels']))
        def verified_event(on,room,who='euler_demo',*,bad_labels=False,note='Information about this source'):
            p={'previousState':2 if on else 1,'newState':1 if on else 2,
                'previousStateLabel':'Offline' if on else 'LIVE',
                'newStateLabel':'Idle' if bad_labels else ('LIVE' if on else 'Offline'),
                'data':{'unique_id':who,'room_info':{'is_live':on,'id':room,'_note':note},
                    'user':{'unique_id':who,'_note':'Creator information'},
                    'raw':{'_note':'Source information'}}}
            return request(json.dumps(p).encode())['action']
        absent='7999000111139'
        three='7999000111140'
        proof.write_text(json.dumps({absent:'ended',three:'live'}))
        assert verified_event(True,absent)=='room_unconfirmed'
        assert not row(absent)
        assert verified_event(True,three,note='Test fixture')=='test_ignored'
        assert verified_event(True,three,bad_labels=True)=='event_unrecognized'
        assert verified_event(True,three,who='foreign_channel')=='channel_not_enabled'
        assert verified_event(True,three)=='start_requested'
        assert verified_event(True,three)=='already_active'
        poll(lambda:row(three).get('comments')==1)
        assert verified_event(False,three)=='room_unconfirmed'
        assert not row(three)['endedAt']
        four='7999000111141'
        proof.write_text(json.dumps({four:'live'}))
        assert verified_event(True,four,'euler_second')=='start_requested'
        poll(lambda:row(four).get('comments')==1)
        proof.write_text(json.dumps({four:'ended'}))
        assert verified_event(False,four,'euler_second')=='stop_requested'
        assert row(four)['endedAt'] and not row(three)['endedAt']
    qa.api.check('verified ambiguous LIVE start and end, reject a Test with an ended room, not close a still-live room')
    qa.api.check('two simultaneous channels, valid start/stop and dedup, reject Test, protect manual, no cross-room disconnect')

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as t: run(Path(t))
    with tempfile.TemporaryDirectory() as t: check_sandbox_flow(Path(t))
