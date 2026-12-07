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

test('normalizeLiveEvent maps chat, like, gift, join and rejects synthetic flags', () => {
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

  const like = normalizeLiveEvent('Like', {
    user: { userId: '881122334455', nickname: 'Anh Tuấn' },
    likeCount: 15
  }, roomId, 'thuongremix19');
  assert.equal(like.kind, 'Like');
  assert.equal(like.content, 'Thả 15 tim');

  const gift = normalizeLiveEvent('Gift', {
    user: { userId: '881122334455', nickname: 'Anh Tuấn' },
    giftId: 5655,
    giftDetails: { giftName: 'Hoa hồng' },
    _comboCount: 3
  }, roomId, 'thuongremix19');
  assert.equal(gift.kind, 'Gift');
  assert.equal(gift.content, 'Tặng 3x Hoa hồng');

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
