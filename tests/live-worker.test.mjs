import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { normalizeHandle, normalizeLiveEvent, createWorker } from '../live-worker/index.mjs';

test('normalizeHandle parses TikTok URLs, @handles, and rejects invalid usernames', () => {
  assert.equal(normalizeHandle('thuongremix19'), 'thuongremix19');
  assert.equal(normalizeHandle(' @ThuongRemix.19 '), 'thuongremix.19');
  assert.equal(normalizeHandle('https://www.tiktok.com/@thuongremix19/live?lang=vi'), 'thuongremix19');
  assert.equal(normalizeHandle('https://tiktok.com/@user_01'), 'user_01');
  assert.equal(normalizeHandle(''), '');
  assert.equal(normalizeHandle('bad handle!'), '');
});

test('normalizeLiveEvent keeps supported customer events, rejects unstable and synthetic events', () => {
  const roomId = '7412345678901234567';
  const now = Date.now() - 1000;
  const chat = normalizeLiveEvent('Comment', {
    common: { msgId: '991122334455', roomId, createTime: String(now) },
    user: { userId: '881122334455', uniqueId: 'khach_a1', nickname: 'Anh Tuấn' },
    comment: 'Học bằng A1 ở đâu vậy?'
  }, roomId, 'thuongremix19');
  assert.equal(chat.kind, 'Comment');
  assert.equal(chat.sourceEventId, '991122334455');
  assert.equal(chat.externalUserId, '881122334455');
  assert.equal(chat.username, 'khach_a1');
  assert.equal(chat.displayName, 'Anh Tuấn');
  assert.equal(chat.content, 'Học bằng A1 ở đâu vậy?');

  for (const kind of ['Gift','Join','Follow','Share']) {
    const event=normalizeLiveEvent(kind, { common:{msgId:'992244',roomId,createTime:now},
      user:{userId:'881122334455',uniqueId:'viewer',profilePictureUrl:'https://example.invalid/avatar'} }, roomId, 'thuongremix19');
    assert.equal(event.kind,kind);
    assert.equal(event.externalUserId,'881122334455');
    assert.equal(event.avatarUrl,'https://example.invalid/avatar');
  }
  assert.equal(normalizeLiveEvent('Like',{common:{msgId:'123'},user:{userId:'456'}},roomId,'channel'),null);
  const missing=normalizeLiveEvent('Join',{common:{msgId:'123'},user:{uniqueId:'123456'}},roomId,'channel');
  assert.equal(missing.externalUserId,'');
  const fallback={common:{createTime:now},user:{userId:'456'},comment:'hello'};
  assert.equal(normalizeLiveEvent('Comment',fallback,roomId,'channel').sourceEventId,normalizeLiveEvent('Comment',fallback,roomId,'channel').sourceEventId);
  assert.equal(normalizeLiveEvent('Comment',{user:{userId:'456'},comment:'hello'},roomId,'channel'),null);

  assert.equal(normalizeLiveEvent('Comment', {
    common: { msgId: '123', roomId },
    user: { userId: '456' },
    comment: 'mock',
    isPreview: true
  }, roomId, 'thuongremix19'), null);
});

test('createWorker auto-reconnects on disconnect and stops when disconnected explicitly', async () => {
  const emitted = [];
  let connects = 0;
  let disconnectCalls = 0;
  let activeHandlers = null;

  const worker = createWorker({
    emit: (m) => emitted.push(m),
    reconnectDelayMs: 30,
    errorRetryDelayMs: 40,
    connectFactory: async (uniqueId, handlers) => {
      connects++;
      activeHandlers = handlers;
      if (connects === 1) throw new Error('User is offline');
      return {
        roomId: '7000000000000000001',
        startTime: Math.floor(Date.now() / 1000) - 5,
        disconnect: async () => { disconnectCalls++; }
      };
    }
  });

  await worker.connect('https://www.tiktok.com/@kenh_test/live');
  assert.equal(connects, 1);
  assert.equal(emitted.at(-2)?.status, 'error');

  await delay(80);
  assert.equal(connects, 2);
  assert.ok(emitted.some((m) => m.t === 'status' && m.status === 'connected' && m.roomId === '7000000000000000001'));

  activeHandlers.onChat({
    common: { msgId: '555666777', roomId: '7000000000000000001' },
    user: { userId: '111222333', uniqueId: 'viewer1', nickname: 'Viewer 1' },
    comment: 'Xin giá bằng B tự động'
  });
  assert.ok(emitted.some((m) => m.t === 'event' && m.kind === 'Comment' && m.content === 'Xin giá bằng B tự động'));

  activeHandlers.onDisconnected();
  await delay(60);
  assert.equal(connects, 3);

  await worker.disconnect('kenh_test');
  const countAfterDisconnect = connects;
  await delay(80);
  assert.equal(connects, countAfterDisconnect);
  assert.ok(disconnectCalls >= 1);
  assert.equal(emitted.at(-2)?.status, 'idle');
});

test('Euler wrong room ignores early comments and never retries', async () => {
  let calls=0, closes=0;
  const seen=[];
  const worker=createWorker({emit:x=>seen.push(x),errorRetryDelayMs:10,reconnectDelayMs:10,
    connectFactory:async (_u,h)=>{
      calls++; h.onChat({comment:'before check',user:{idStr:'400'}});
      return {roomId:'999999',disconnect:async()=>{closes++;h.onDisconnected();}};
    }});
  await worker.handleCommand({cmd:'connect',uniqueId:'kenh_test',expectedRoom:'123456',connectionId:'test-id'});
  await delay(45);
  assert.equal(calls,1);
  assert.equal(closes,1);
  assert.equal(seen.filter(x=>x.t==='event').length,0);
  assert.equal(seen.at(-1).status,'error');
  await worker.stopAll();
});

test('Euler stop cancels an in-flight handshake, ignores wrong room, and closes eventual socket', async () => {
  const seen=[];
  let resolveConnect, closeCount=0;
  const handshake=new Promise(resolve=>{resolveConnect=resolve;});
  const worker=createWorker({emit:x=>seen.push(x),connectFactory:async()=>handshake});
  const pending=worker.handleCommand({cmd:'connect',uniqueId:'kenh_test',expectedRoom:'123456',connectionId:'handshake'});
  await delay(5);
  await worker.handleCommand({cmd:'disconnect',uniqueId:'kenh_test',endRoom:'123457',connectionId:'handshake'});
  assert.equal(seen.filter(x=>x.t==='end').length,0);
  await worker.handleCommand({cmd:'disconnect',uniqueId:'kenh_test',endRoom:'123456',connectionId:'handshake',endedAt:'fixture'});
  resolveConnect({roomId:'123456',disconnect:async()=>{closeCount++;}});
  await pending;
  assert.equal(closeCount,1);
  assert.equal(seen.filter(x=>x.t==='end').length,1);
  assert.ok(!seen.some(x=>x.status==='connected'));
});

test('Euler retries are bounded and natural stream end stops both manual and Euler reconnect', async () => {
  const seen=[];
  let calls=0, handlers;
  const worker=createWorker({emit:x=>seen.push(x),errorRetryDelayMs:12,reconnectDelayMs:12,
    connectFactory:async (_u,h)=>{
      calls++;handlers=h;
      if(calls<=3)throw Error('outage');
      return {roomId:'123456',disconnect:async()=>h.onDisconnected()};
    }});
  await worker.handleCommand({cmd:'connect',uniqueId:'kenh_test',expectedRoom:'123456',connectionId:'retry'});
  await delay(80);
  assert.equal(calls,3);
  for (const expectedRoom of ['123456','']) {
    await worker.handleCommand({cmd:'connect',uniqueId:'kenh_test',expectedRoom,connectionId:expectedRoom});
    handlers.onStreamEnd();
    handlers.onDisconnected();
    handlers.onStreamEnd();
    await delay(50);
  }
  assert.equal(calls,5);
  assert.equal(seen.filter(x=>x.t==='end').length,2);
  assert.equal(seen.at(-1).status,'idle');
  await worker.stopAll();
});
