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
  return new Date(now).toISOString();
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
  const fallback = String(user.uniqueId ?? user.displayId ?? d?.uniqueId ?? '').trim();
  return fallback.slice(0, 160);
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
  if (!d || typeof d !== 'object' || isSynthetic(d)) return null;
  const common = d?.common ?? {};
  const eventRoom = d?.roomId ?? common.roomId;
  if (roomId && eventRoom != null && String(eventRoom) !== '0' && safeId(eventRoom) && safeId(eventRoom) !== roomId) {
    return null;
  }

  const externalUserId = userIdOf(d);
  if (!externalUserId) return null;

  const occurredAt = toIsoTime(d.createTime ?? common.createTime ?? d.timestamp);
  let content = '';
  if (kind === 'Comment') {
    content = String(d.comment ?? d.content ?? d.text ?? '').trim();
    if (!content || content.length > 3000) return null;
  } else if (kind === 'Like') {
    const count = Math.max(1, Number(d.count ?? d.likeCount ?? 1) || 1);
    content = `Thả ${count} tim`;
  } else if (kind === 'Gift') {
    const count = Math.max(1, Number(d._comboCount ?? d.repeatCount ?? d.comboCount ?? 1) || 1);
    const giftName = String(
      d.giftDetails?.giftName || d.extendedGiftInfo?.name || d.giftName || (d.giftId ? `quà mã ${d.giftId}` : 'quà')
    ).trim();
    content = `Tặng ${count}x ${giftName}`.slice(0, 3000);
  } else if (kind === 'Join') {
    content = 'Vào phòng LIVE';
  }

  const sourceEventId = eventIdOf(d, kind, externalUserId, occurredAt, content);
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
    occurredAt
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

  const pendingGifts = new Map();
  const clearPendingGifts = () => {
    for (const pg of pendingGifts.values()) clearTimeout(pg.timer);
    pendingGifts.clear();
  };

  conn.on(WebcastEvent.CHAT, (d) => handlers.onChat(d));
  conn.on(WebcastEvent.LIKE, (d) => handlers.onLike(d));
  conn.on(WebcastEvent.MEMBER, (d) => handlers.onJoin(d));
  conn.on(WebcastEvent.GIFT, (d) => {
    const isEnd = d.repeatEnd === 1 || d.repeatEnd === true || d.repeat_end === 1 || d.repeat_end === true;
    const cnt = Math.max(1, Number(d.repeatCount ?? d.comboCount ?? 1) || 1);
    const key = `${userIdOf(d) || 'u'}|${d.giftId ?? 'g'}`;
    let pg = pendingGifts.get(key);
    if (!isEnd) {
      if (!pg) {
        pg = { d, cnt };
        pendingGifts.set(key, pg);
      }
      pg.d = d;
      pg.cnt = Math.max(pg.cnt, cnt);
      clearTimeout(pg.timer);
      pg.timer = setTimeout(() => {
        pendingGifts.delete(key);
        handlers.onGift({ ...pg.d, _comboCount: pg.cnt });
      }, 8000);
      return;
    }
    if (pg) {
      clearTimeout(pg.timer);
      pendingGifts.delete(key);
    }
    handlers.onGift({ ...d, _comboCount: Math.max(cnt, pg?.cnt || 0) });
  });

  conn.on(WebcastEvent.STREAM_END, () => handlers.onStreamEnd());
  conn.on(ControlEvent.DISCONNECTED, () => {
    clearPendingGifts();
    handlers.onDisconnected();
  });
  conn.on(ControlEvent.ERROR, (err) => handlers.onError(err));

  const state = await conn.connect();
  const info = state?.roomInfo ?? {};
  return {
    roomId: String(state?.roomId ?? ''),
    startTime: info.start_time ?? info.startTime ?? null,
    disconnect: async () => {
      clearPendingGifts();
      try {
        await conn.disconnect();
      } catch {}
    }
  };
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
        attemptId: 0
      };
      channels.set(uniqueId, entry);
    }
    return entry;
  }

  function pushStatus(entry) {
    emit({
      t: 'status',
      uniqueId: entry.uniqueId,
      status: entry.status,
      roomId: entry.roomId,
      error: entry.error
    });
  }

  function scheduleReconnect(entry, delayMs, attemptId) {
    if (!entry.shouldAutoReconnect || entry.attemptId !== attemptId) return;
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

    entry.status = 'connecting';
    entry.error = '';
    pushStatus(entry);

    let activeRoomId = '';
    let endedHandled = false;

    const emitNormalized = (kind, d) => {
      if (entry.attemptId !== attemptId) return;
      const ev = normalizeLiveEvent(kind, d, activeRoomId || entry.roomId, entry.uniqueId);
      if (ev) emit(ev);
    };

    try {
      const conn = await connectFactory(entry.uniqueId, {
        onChat: (d) => emitNormalized('Comment', d),
        onLike: (d) => emitNormalized('Like', d),
        onGift: (d) => emitNormalized('Gift', d),
        onJoin: (d) => emitNormalized('Join', d),
        onStreamEnd: () => {
          if (entry.attemptId !== attemptId || endedHandled) return;
          endedHandled = true;
          emit({
            t: 'end',
            uniqueId: entry.uniqueId,
            roomId: activeRoomId || entry.roomId,
            endedAt: new Date().toISOString()
          });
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
      entry.conn = conn;
      entry.roomId = activeRoomId;
      entry.status = 'connected';
      entry.error = '';
      emit({
        t: 'status',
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

  async function connect(rawUniqueId) {
    const uniqueId = normalizeHandle(rawUniqueId);
    if (!uniqueId) {
      emit({ t: 'status', uniqueId: String(rawUniqueId || ''), status: 'error', roomId: '', error: 'Tên kênh TikTok không hợp lệ.' });
      return;
    }
    const entry = getOrCreate(uniqueId);
    entry.shouldAutoReconnect = true;
    await startConnect(entry);
  }

  async function disconnect(rawUniqueId) {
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
    entry.shouldAutoReconnect = false;
    entry.attemptId++;
    await closeActiveConnection(entry);
    entry.status = 'idle';
    entry.error = '';
    pushStatus(entry);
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
    if (msg.cmd === 'connect') await connect(msg.uniqueId);
    else if (msg.cmd === 'disconnect') await disconnect(msg.uniqueId);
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
      await worker.handleCommand(msg);
    } catch (err) {
      process.stdout.write(JSON.stringify({ t: 'log', uniqueId: '', message: 'Lệnh worker lỗi: ' + String(err?.message || err) }) + '\n');
    }
  }
  await worker.stopAll();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((err) => {
    process.stderr.write(String(err?.stack || err) + '\n');
    process.exitCode = 1;
  });
}
