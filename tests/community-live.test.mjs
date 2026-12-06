import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { normalizeCommunityChat, receiveRoom, handle, probeLive } from '../connector/community-live.mjs';

const now = Date.now() - 1000;
const gameChat = (room, n = '1') => ({
    common: { roomId: room, msgId: '98765432101234567'+n, createTime: String(now) },
    user: { userId: '9876543210987654321', uniqueId: 'qa_visitor', nickname: 'QA' },
    comment:'Em muốn học bằng A1'
});

test('preserve numeric identifiers, require evidence of identity, and reject other rooms and mock flags',()=>{
    const room='1234567891234567891';
    const chat=gameChat(room);
    const e=normalizeCommunityChat(chat,room,'QA');
    assert.equal(e.externalUserId,'9876543210987654321');
    assert.equal(e.sourceEventId,'987654321012345671');
    const protobuf=normalizeCommunityChat({...chat,user:{idStr:'9876543210987654321',id:0,displayId:'raw_user'}},room,'QA');
    assert.equal(protobuf.externalUserId,e.externalUserId);
    assert.equal(protobuf.username,'raw_user');
    assert.equal(normalizeCommunityChat(chat,'999','QA'),null);
    assert.equal(normalizeCommunityChat({...chat,user:{uniqueId:'name_only'}},room,'QA'),null);
    assert.equal(normalizeCommunityChat({...chat,user:{userId:9876543210987654321}},room,'QA'),null);
    assert.equal(normalizeCommunityChat({...chat,isPreview:true},room,'QA'),null);
    assert.equal(handle(' @User001 '),'user001');
});

test('three parallel rooms use independent intake, recover the same start and stop independently',async()=>{
    const base=mkdtempSync(join(tmpdir(),'dkhlx-room-'));
    try {
        const keys=['1234567891','1234567892','1234567893'];
        const posts=new Map();
        const roomStream=(key,mode)=>{
            return receiveRoom({directory:join(base,key),binding:key,origin:'QA',notify:()=>{},
                connect:async (observer)=>{
                    observer.chat(gameChat(key));
                    if(mode==='end') observer.end();
                    else observer.disconnect();
                    return {roomId:key,startTime:now-1000,close:()=>{}};
                },
                post:async (route,body)=>{
                    const entries=posts.get(key)??[];
                    posts.set(key, entries);entries.push({route,body});
                    if(route==='sessions')return {id:Number(key)};
                    if(route==='interactions/batch')return {accepted:body.events.length,duplicates:0};
                    return {};
                }});
        };
        assert.deepEqual(await Promise.all(keys.map(key=>roomStream(key,key===keys[1]?'disconnect':'end'))),
            ['ended','disconnected','ended']);
        for(const key of keys) {
            const [s,b]=posts.get(key);
            assert.equal(s.body.externalRoomId,key);
            assert.equal(b.body.sessionId,Number(key));
            assert.equal(b.body.events.length,1);
        }
        const second=keys[1];
        const start=posts.get(second)[0].body.startedAt;
        assert.equal(await roomStream(second,'end'),'ended');
        assert.equal(posts.get(second).filter(i=>i.route==='sessions')[1].body.startedAt,start);
        assert.equal(posts.get(second).filter(i=>i.route.endsWith('/gaps')).length,1);
    } finally { await rm(base,{recursive:true,force:true}); }
});


test('live probe accepts only the one deliberate code from the connected room',async()=>{
    const room='1234567891';
    const marker='DKHLX-A12B34CD';
    const messages=[];
    let closed=false;
    const matching=await probeLive({marker,timeoutMs:1000,notify:line=>messages.push(line),
        connect:async events=>{
            events.chat({...gameChat(room),comment:'Không lưu bình luận này'});
            events.chat({...gameChat(room),comment:marker});
            return {roomId:room, close:()=>{closed=true;}};
        }});
    assert.equal(matching,'received');
    assert.equal(closed,true);
    assert.equal(messages.length,1);
    assert.ok(messages[0].includes(marker));
    assert.ok(!messages[0].includes('Không lưu bình luận này'));
    const wrongRoom=await probeLive({marker,timeoutMs:30,notify:()=>{},
        connect:async events=>{
            events.chat({...gameChat('99999'),comment:marker});
            return {roomId:room};
        }});
    assert.equal(wrongRoom,'timeout');
});
