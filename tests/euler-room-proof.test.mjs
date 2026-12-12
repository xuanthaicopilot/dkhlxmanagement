import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTikTokRoomRedirect, verifyRoomStatus } from '../live-worker/index.mjs';

const handle = 'synthetic.channel', id = '7999000111198';
const response = (status, owner = { display_id: handle }, room = id, code = 0) =>
  ({ status_code: code, data: { status, id_str: room, owner } });
const run = data => verifyRoomStatus(handle, id, async () => data);
test('only the exact room and owner can independently prove live or ended', async () => {
  assert.equal(await run(response(2)), 'live');
  assert.equal(await run(response(4)), 'ended');
  assert.equal(await run(response(2, { unique_id: handle.toUpperCase() })), 'live');
  for (const bad of [response(3), response('2'), response(2, {}),
    response(2, { display_id: handle, unique_id: 'other' }), response(2, { unique_id: 'other' }),
    response(2, { display_id: handle }, '7999000111199'), response(4, {}, id, 1), null]) {
    assert.equal(await run(bad), 'unknown');
  }
});
test('a missing response or invalid input cannot verify a room', async () => {
  let called = false;
  assert.equal(await verifyRoomStatus(handle, '00000', async () => { called = true; }), 'unknown');
  assert.equal(called, false);
  assert.equal(await verifyRoomStatus(handle, id, async () => { throw Error('timeout'); }), 'unknown');
});


test('one redirect may stay on the verified TikTok HTTPS host only', () => {
  const check = value => checkTikTokRoomRedirect({ url: new URL(value) });
  assert.doesNotThrow(() => check('https://webcast.tiktok.com/webcast/room/info/'));
  for (const value of ['http://webcast.tiktok.com/', 'https://webcast.tiktok.com:444/',
    'https://webcast.tiktok.com.example/', 'https://tiktok.com/',
    'https://user@webcast.tiktok.com/']) assert.throws(() => check(value));
});
