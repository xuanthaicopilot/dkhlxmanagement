import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

export function normalizeHandle(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^.*tiktok\.com\/@?/i, '')
    .replace(/^@/, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
  return /^[a-z0-9._]{1,24}$/.test(cleaned) ? cleaned : '';
}

function safeId(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return '';
  const s = String(value ?? '').trim();
  return ['bigint', 'number', 'string'].includes(typeof value) && /^\d{1,40}$/.test(s) && /[1-9]/.test(s) ? s : '';
}

function toIsoTime(raw) {
  const now = Date.now();
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = Number(raw);
    const ms = Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : Date.parse(String(raw));
    if (Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms <= now + 300_000) {
      return new Date(ms).toISOString();
    }
  }
  return null;
}

function isSynthetic(d) {
  const user = d?.user ?? {};
  return [d, user].some(
    (x) =>
      x &&
      (x.isTest ||
        x.isMock ||
        x.isPreview ||
        x.isNpc ||
        x.isSynthetic ||
        /mock|preview|simulat|fixture|npc/i.test(String(x.source || '')))
  );
}

function userIdOf(d) {
  const user = d?.user ?? {};
  const numeric = safeId(user.idStr) || safeId(user.userId) || safeId(user.id) || safeId(d?.userId);
  if (numeric) return numeric;
  return ''; // Never infer identity from a mutable username.
}

function usernameOf(d) {
  const user = d?.user ?? {};
  return String(user.uniqueId ?? user.displayId ?? d?.uniqueId ?? '').trim().slice(0, 100);
}

function displayNameOf(d) {
  const user = d?.user ?? {};
  return String(user.nickname ?? d?.nickname ?? usernameOf(d) ?? 'Khách').trim().slice(0, 160);
}

function eventIdOf(d, kind, externalUserId, occurredAt, content) {
  const common = d?.common ?? {};
  const explicit = safeId(d?.msgId) || safeId(common.msgId) || safeId(d?.messageId);
  if (explicit) return explicit;
  const digest = createHash('sha256')
    .update(JSON.stringify([kind, externalUserId, occurredAt, content]))
    .digest('hex')
    .slice(0, 24);
  return `${kind.toLowerCase()}-${digest}`;
}

export function normalizeLiveEvent(kind, d, roomId, uniqueId) {
  if (!['Comment','Join','Gift','Follow','Share'].includes(kind) || !d || typeof d !== 'object' || isSynthetic(d)) return null;
  const common = d?.common ?? {};
  const eventRoom = d?.roomId ?? common.roomId;
  if (roomId && eventRoom != null && String(eventRoom) !== '0' && safeId(eventRoom) && safeId(eventRoom) !== roomId) {
    return null;
  }

  const externalUserId = userIdOf(d);
  const sourceTime = toIsoTime(d.createTime ?? common.createTime ?? d.timestamp);
  const explicit = safeId(d?.msgId) || safeId(common.msgId) || safeId(d?.messageId);
  // No stable provider ID or timestamp: no safe replay boundary. Do not manufacture a new event every retry.
  if (!explicit && !sourceTime) return null;
  // Without a user ID, stable source event ID is required to avoid merging unrelated people.
  if (!externalUserId && !explicit) return null;
  const occurredAt = sourceTime ?? new Date().toISOString();
  const content = kind === 'Comment' ? String(d.comment ?? d.content ?? d.text ?? '').trim() :
    kind === 'Gift' ? String(d.giftName ?? d.giftDetails?.giftName ?? d.giftId ?? 'Gift').slice(0, 300) : kind;
  if ((kind === 'Comment' && !content) || content.length > 3000) return null;
  const user = d.user ?? {};
  const avatar = user.profilePictureUrl ?? user.avatarThumb?.urlList?.[0] ?? user.avatarThumb?.url_list?.[0] ?? '';
  const avatarUrl = typeof avatar === 'string' && avatar.startsWith('https://') ? avatar.slice(0,2048) : '';
  const sourceEventId = eventIdOf(d, kind, externalUserId, sourceTime, content);
  return {
    t: 'event',
    uniqueId,
    roomId: String(roomId || ''),
    kind,
    sourceEventId,
    externalUserId,
    username: usernameOf(d),
    displayName: displayNameOf(d),
    content,
    occurredAt,
    sourceTimeKnown: !!sourceTime,
    avatarUrl
  };
}

let cachedTikTokLib = null;
async function defaultConnectFactory(uniqueId, handlers) {
  cachedTikTokLib ||= await import('tiktok-live-connector');
  const { TikTokLiveConnection, WebcastEvent, ControlEvent } = cachedTikTokLib;
  const conn = new TikTokLiveConnection(uniqueId, {
    enableExtendedGiftInfo: false,
    processInitialData: false
  });

  conn.on(WebcastEvent.CHAT, (d) => handlers.onChat(d));
  conn.on(WebcastEvent.MEMBER, (d) => handlers.onJoin(d));
  conn.on(WebcastEvent.GIFT, (d) => handlers.onGift(d));
  conn.on(WebcastEvent.FOLLOW, (d) => handlers.onFollow(d));
  conn.on(WebcastEvent.SHARE, (d) => handlers.onShare(d));

  conn.on(WebcastEvent.STREAM_END, () => handlers.onStreamEnd());
  conn.on(ControlEvent.DISCONNECTED, () => {
    handlers.onDisconnected();
  });
  conn.on(ControlEvent.ERROR, (err) => handlers.onError(err));

  const state = await conn.connect();
  const info = state?.roomInfo ?? {};
  return {
    roomId: String(state?.roomId ?? ''),
    startTime: info.start_time ?? info.startTime ?? null,
    disconnect: async () => {
      try {
        await conn.disconnect();
      } catch {}
    }
  };
}

// This uses the pinned connector's TikTok room-info route only. No Euler
// fallback, no chat connection, and no printing provider response content.
export async function verifyRoomStatus(uniqueId, roomId, readRoom) {
  if (!/^[a-z0-9._]{1,24}$/.test(uniqueId ?? '') ||
      !/^[0-9]{5,32}$/.test(roomId ?? '') || /^0+$/.test(roomId)) return 'unknown';
  try {
    const response = await readRoom(uniqueId, roomId);
    const room = response?.data;
    const owner = [room?.owner?.display_id, room?.owner?.unique_id]
      .filter(x => typeof x === 'string' && x.length)
      .map(x => x.toLowerCase());
    if (response?.status_code !== 0 || room?.id_str !== roomId ||
        !owner.length || owner.some(x => x !== uniqueId)) return 'unknown';
    return room.status === 2 ? 'live' : room.status === 4 ? 'ended' : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function checkTikTokRoomRedirect({ url }) {
  if (url?.protocol !== 'https:' || url.hostname !== 'webcast.tiktok.com' ||
      (url.port && url.port !== '443') || url.username || url.password) {
    throw new Error('Unexpected TikTok room redirect');
  }
}

async function readTikTokRoom(uniqueId, roomId) {
  const { TikTokLiveConnection } = await import('tiktok-live-connector');
  const c = new TikTokLiveConnection(uniqueId, {
    webClientOptions: {
      timeout: { request: 4500 }, retry: { limit: 0 }, maxRedirects: 1,
      hooks: { beforeRedirect: [checkTikTokRoomRedirect] }
    }
  });
  // The library can emit a Node error event as well as reject the promise.
  c.on('error', () => {});
  return c.fetchRoomInfo(roomId);
}

export function createWorker({
  connectFactory = defaultConnectFactory,
  emit = (msg) => process.stdout.write(JSON.stringify(msg) + '\n'),
  reconnectDelayMs = 8000,
  errorRetryDelayMs = 12000
} = {}) {
  const channels = new Map();

  function getOrCreate(uniqueId) {
    let entry = channels.get(uniqueId);
    if (!entry) {
      entry = {
        uniqueId,
        status: 'idle',
        roomId: '',
        error: '',
        conn: null,
        shouldAutoReconnect: false,
        reconnectTimer: null,
        attemptId: 0,
        expectedRoom: '', connectionId: '', tries: 0
      };
      channels.set(uniqueId, entry);
    }
    return entry;
  }

  function pushStatus(entry) {
    emit({
      t: 'status',
      connectionId: entry.connectionId,
      uniqueId: entry.uniqueId,
      status: entry.status,
      roomId: entry.roomId,
      error: entry.error
    });
  }

  function scheduleReconnect(entry, delayMs, attemptId) {
    if (!entry.shouldAutoReconnect || entry.attemptId !== attemptId) return;
    if (entry.expectedRoom && entry.tries >= 3) {
      entry.shouldAutoReconnect = false;
      entry.status = 'error';
      entry.error = 'Đã dừng sau 3 lần thử đúng phiên; dùng nút Kết nối nếu cần.';
      pushStatus(entry);
      return;
    }
    clearTimeout(entry.reconnectTimer);
    entry.reconnectTimer = setTimeout(() => {
      if (entry.shouldAutoReconnect && entry.attemptId === attemptId && entry.status !== 'connected') {
        void startConnect(entry);
      }
    }, delayMs);
  }

  async function closeActiveConnection(entry) {
    clearTimeout(entry.reconnectTimer);
    entry.reconnectTimer = null;
    const prev = entry.conn;
    entry.conn = null;
    if (prev) {
      try {
        await prev.disconnect();
      } catch {}
    }
  }

  async function startConnect(entry) {
    const attemptId = ++entry.attemptId;
    await closeActiveConnection(entry);
    if (!entry.shouldAutoReconnect || entry.attemptId !== attemptId) return;

    entry.tries++;
    entry.status = 'connecting';
    entry.error = '';
    pushStatus(entry);

    let activeRoomId = '';
    let endedHandled = false;

    const emitNormalized = (kind, d) => {
      if (entry.attemptId !== attemptId || !activeRoomId || !entry.shouldAutoReconnect) return;
      const ev = normalizeLiveEvent(kind, d, activeRoomId, entry.uniqueId);
      if (ev) emit({ ...ev, connectionId: entry.connectionId });
    };

    try {
      const conn = await connectFactory(entry.uniqueId, {
        onChat: (d) => emitNormalized('Comment', d),
        onJoin: (d) => emitNormalized('Join', d),
        onGift: (d) => emitNormalized('Gift', d),
        onFollow: (d) => emitNormalized('Follow', d),
        onShare: (d) => emitNormalized('Share', d),
        onStreamEnd: () => {
          if (entry.attemptId !== attemptId || endedHandled) return;
          endedHandled = true;
          entry.shouldAutoReconnect = false;
          clearTimeout(entry.reconnectTimer);
          emitEnd(entry, activeRoomId || entry.roomId, new Date().toISOString());
          entry.status = 'idle';
          pushStatus(entry);
          void closeActiveConnection(entry);
        },
        onDisconnected: () => {
          if (entry.attemptId !== attemptId || !entry.shouldAutoReconnect) return;
          entry.conn = null;
          entry.status = 'disconnected';
          pushStatus(entry);
          emit({ t: 'log', uniqueId: entry.uniqueId, message: `Mất kết nối @${entry.uniqueId}, thử lại sau ${Math.round(reconnectDelayMs / 1000)} giây...` });
          scheduleReconnect(entry, reconnectDelayMs, attemptId);
        },
        onError: (err) => {
          if (entry.attemptId !== attemptId) return;
          const msg = String(err?.info || err?.message || err || '');
          if (msg) emit({ t: 'log', uniqueId: entry.uniqueId, message: `TikTok lỗi (@${entry.uniqueId}): ${msg}` });
        }
      });

      if (!entry.shouldAutoReconnect || entry.attemptId !== attemptId) {
        await conn?.disconnect?.();
        return;
      }

      activeRoomId = String(conn?.roomId || '');
      if (entry.expectedRoom && activeRoomId !== entry.expectedRoom) {
        entry.shouldAutoReconnect = false;
        await conn?.disconnect?.();
        if (entry.attemptId !== attemptId) return;
        entry.status = 'error';
        entry.error = 'Phiên TikTok không khớp tín hiệu Euler; đã bỏ qua.';
        pushStatus(entry);
        return;
      }
      entry.conn = conn;
      entry.roomId = activeRoomId;
      entry.status = 'connected';
      entry.error = '';
      emit({
        t: 'status',
        connectionId: entry.connectionId,
        uniqueId: entry.uniqueId,
        status: 'connected',
        roomId: activeRoomId,
        startTime: conn?.startTime ?? null,
        error: ''
      });
      emit({ t: 'log', uniqueId: entry.uniqueId, message: `Đã kết nối LIVE @${entry.uniqueId} (phòng ${activeRoomId || '?'})` });
    } catch (err) {
      if (entry.attemptId !== attemptId || !entry.shouldAutoReconnect) return;
      entry.conn = null;
      entry.status = 'error';
      entry.error = String(err?.message || err || 'Không kết nối được');
      pushStatus(entry);
      emit({ t: 'log', uniqueId: entry.uniqueId, message: `Không kết nối được @${entry.uniqueId}: ${entry.error}` });
      scheduleReconnect(entry, errorRetryDelayMs, attemptId);
    }
  }

  function emitEnd(entry, roomId, endedAt) {
    if (roomId) emit({t:'end',uniqueId:entry.uniqueId,connectionId:entry.connectionId,roomId,endedAt});
  }

  async function connect(rawUniqueId, expectedRoom, connectionId) {
    const uniqueId = normalizeHandle(rawUniqueId);
    if (!uniqueId) {
      emit({ t: 'status', uniqueId: String(rawUniqueId || ''), status: 'error', roomId: '', error: 'Tên kênh TikTok không hợp lệ.' });
      return;
    }
    const entry = getOrCreate(uniqueId);
    entry.roomId = '';
    entry.expectedRoom = typeof expectedRoom === 'string' ? expectedRoom : '';
    entry.connectionId = typeof connectionId === 'string' ? connectionId : '';
    entry.tries = 0;
    entry.shouldAutoReconnect = true;
    await startConnect(entry);
  }

  async function disconnect(rawUniqueId, endRoom, endedAt, connectionId) {
    const uniqueId = normalizeHandle(rawUniqueId);
    if (!uniqueId) {
      await stopAll();
      return;
    }
    const entry = channels.get(uniqueId);
    if (!entry) {
      emit({ t: 'status', uniqueId, status: 'idle', roomId: '', error: '' });
      return;
    }
    if (endRoom && (entry.expectedRoom !== endRoom || entry.connectionId !== connectionId)) return;
    entry.shouldAutoReconnect = false;
    entry.attemptId++;
    if (endRoom) emitEnd(entry, endRoom, endedAt);
    entry.status = 'idle';
    entry.error = '';
    pushStatus(entry);
    await closeActiveConnection(entry);
    emit({ t: 'log', uniqueId, message: `Đã ngắt kết nối @${uniqueId}` });
  }

  async function stopAll() {
    for (const entry of channels.values()) {
      entry.shouldAutoReconnect = false;
      entry.attemptId++;
      await closeActiveConnection(entry);
      entry.status = 'idle';
      entry.error = '';
    }
  }

  async function handleCommand(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.cmd === 'connect') await connect(msg.uniqueId, msg.expectedRoom, msg.connectionId);
    else if (msg.cmd === 'disconnect') await disconnect(msg.uniqueId, msg.endRoom, msg.endedAt, msg.connectionId);
    else if (msg.cmd === 'stop') await stopAll();
  }

  return { connect, disconnect, stopAll, handleCommand, channels };
}

async function runCli() {
  const worker = createWorker();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const shutdown = async () => {
    await worker.stopAll();
    rl.close();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const msg = JSON.parse(trimmed);
      if (msg?.cmd === 'stop') {
        await worker.stopAll();
        break;
      }
      // Do not block a matching stop (or a different channel) on an in-flight handshake.
      if (msg?.cmd === 'connect') void worker.handleCommand(msg).catch(() => {});
      else await worker.handleCommand(msg);
    } catch (err) {
      process.stdout.write(JSON.stringify({ t: 'log', uniqueId: '', message: 'Lệnh worker lỗi: ' + String(err?.message || err) }) + '\n');
    }
  }
  await worker.stopAll();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const task = process.argv[2] === '--verify-room'
    ? verifyRoomStatus(process.argv[3], process.argv[4], readTikTokRoom)
        .then(result => process.stdout.write(result + '\n'))
    : runCli();
  task.catch((err) => {
    process.stderr.write(String(err?.stack || err) + '\n');
    process.exitCode = 1;
  });
}
