import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { Spool, normalize, flush } from './tikfinity.mjs';

export function handle(value) {
    return String(value ?? '').trim().replace(/^@/, '').toLowerCase();
}

function id(value) {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) return '';
    return ['bigint', 'number', 'string'].includes(typeof value) && /^\d{1,40}$/.test(String(value)) && /[1-9]/.test(String(value)) ? String(value) : '';
}

export function normalizeCommunityChat(data, room, origin) {
    const user = data?.user ?? {};
    const common = data?.common ?? {};
    const eventRoom = data?.roomId ?? common.roomId;
    if (eventRoom != null && String(eventRoom)!=='0' && id(eventRoom) !== room) return null;
    const safeId = id(data?.msgId) || id(common.msgId) || id(data?.messageId);
    const safeUser = id(user.idStr) || id(user.userId) || id(user.id) || id(data?.userId);
    if (!safeId || !safeUser) return null;
    const envelope = {
        event: 'chat',
        data: { roomId: room, msgId: safeId, userId: safeUser,
            createTime: String(data.createTime ?? common.createTime ?? ''), comment: data.comment,
            uniqueId: user.uniqueId ?? user.displayId ?? data.uniqueId, nickname: user.nickname ?? data.nickname,
            source: data.source, isTest: data.isTest || user.isTest, isMock: data.isMock || user.isMock,
            isPreview: data.isPreview || user.isPreview, isNpc: data.isNpc || user.isNpc, isSynthetic: data.isSynthetic || user.isSynthetic }
    };
    return normalize(JSON.stringify(envelope), room, origin);
}

function epoch(value) {
    const n = Number(value);
    const ms = n < 1e12 ? n * 1000 : n;
    return Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms <= Date.now() + 300000 ? ms : null;
}

function report(message) {
    process.stdout.write(message + '\n');
}

function withIntake(origin, token, action) {
    return async (route, body) => {
        const res = await fetch(origin + '/api/intake/live/' + route, {
            method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
            headers: {'Content-Type':'application/json',Authorization:'Bearer '+token,'X-Request-Time':String(Math.floor(Date.now()/1000))},
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        if (!res.ok) throw Object.assign(new Error(action), {status:res.status});
        return res.json();
    };
}

export async function receiveRoom({ connect, post, directory, binding, origin, notify = report, signal }) {
    const staged = [];
    let room, spool, endedAt, sessionId, close;
    let interrupted = false;
    let writeFailed = false;
    let rejectCount = 0;
    let receivedCount = 0;
    let atMaximum = 0;
    const accept = data => {
        if (!spool) {
            if (staged.length < 100) staged.push(data); else writeFailed = true;
            return;
        }
        const event = normalizeCommunityChat(data, room, origin);
        if (!event) {rejectCount++; return;}
        try {
            spool.accept(event);
            receivedCount++;
            atMaximum = Math.max(atMaximum, Date.parse(event.occurredAt));
        } catch {
            writeFailed = true;
            close?.();
        }
    };

    try {
        const live = await connect({chat:accept, end:()=>{endedAt = Date.now();}, disconnect:()=>{interrupted=true;}},signal);
        close = live.close;
        room = id(live.roomId);
        if (!room || signal?.aborted) return 'stopped';
        mkdirSync(directory,{recursive:true});
        const fingerprint = createHash('sha256').update(JSON.stringify([binding,room,origin])).digest('hex');
        spool = new Spool(join(directory,room+'.db'),fingerprint);
        spool.resume();
        const previous = spool.db.prepare('SELECT StartedAt FROM RoomStart WHERE Id=1').get()?.StartedAt;
        const received = Date.now();
        const earliest = Math.min(received,...staged.map(e=>epoch(e?.createTime ?? e?.common?.createTime) ?? received));
        const reportedStart = epoch(live.startTime);
        const startedAt = previous || new Date(Math.min(reportedStart ?? received,earliest)).toISOString();
        spool.db.prepare('INSERT OR IGNORE INTO RoomStart VALUES(1,?)').run(startedAt);
        for (const message of staged) accept(message);
        notify('Đã kết nối LIVE. Đang kiểm tra đường đồng bộ.');
        let misses = 0;
        while (!signal?.aborted) {
            if (writeFailed) throw new Error('spool-error');
            try {
                sessionId ??= (await post('sessions',{externalRoomId:room,startedAt})).id;
                for (const gap of spool.db.prepare('SELECT * FROM Gaps WHERE Ended IS NOT NULL LIMIT 10').all()) {
                    await post('sessions/'+sessionId+'/gaps',{externalId:gap.Id,startedAt:gap.Started,endedAt:gap.Ended});
                    spool.db.prepare('DELETE FROM Gaps WHERE Id=?').run(gap.Id);
                }
                await flush(spool,sessionId,post);
                const count=spool.db.prepare("SELECT COUNT(*) AS count FROM Events WHERE State='Pending'").get().count;
                const failed=spool.db.prepare("SELECT COUNT(*) AS count FROM Events WHERE State='DeadLetter'").get().count;
                notify('LIVE | Nhận '+receivedCount+' | Chờ '+count+' | Lỗi '+failed+' | Bỏ '+rejectCount);
                misses = 0;
                if (endedAt && count === 0) {
                    const end = new Date(Math.max(endedAt,atMaximum,Date.parse(startedAt))).toISOString();
                    await post('sessions/'+sessionId+'/end',{endedAt:end});
                    return failed===0?'ended':'ended-with-errors';
                }
                if (interrupted && !endedAt) {
                    spool.gap();
                    return 'disconnected';
                }
            } catch (error) {
                if ([401,403,409].includes(error.status)) throw error;
                misses++;
                notify('DKHLX tạm thời chưa nhận. Hàng đợi vẫn lưu trên máy.');
                if (misses>=5) return 'upload-paused';
            }
            await delay(misses ? 1000 * 2 ** Math.min(misses, 4) : 1500,undefined,{signal});
        }
        return 'stopped';
    } finally {
        close?.();
        spool?.db.close();
    }
}

function signingLimited(error) {
    return error?.name === 'SignatureRateLimitError' || error?.status === 429 || error?.response?.statusCode === 429;
}

async function source(username, moduleDir) {
    const pkg = JSON.parse(readFileSync(join(moduleDir,'package.json'),'utf8'));
    if (pkg.name!=='tiktok-live-connector' || pkg.version!=='2.5.0') throw new Error('Bản connector cần đúng 2.5.0.');
    const {TikTokLiveConnection, WebcastEvent, ControlEvent} = await import(pathToFileURL(join(moduleDir,'dist','index.js')).href);
    return async (handlers,signal) => {
        const connection = new TikTokLiveConnection(username,{
            enableExtendedGiftInfo:false, processInitialData:false, authenticateWs:false, useMobile:false
        });
        const close = () => {
            signal?.removeEventListener('abort',close);
            try { connection.disconnect(); } catch {}
        };
        signal?.addEventListener('abort',close,{once:true});
        connection.on(WebcastEvent.CHAT,handlers.chat);
        connection.on(WebcastEvent.STREAM_END,handlers.end);
        connection.on(ControlEvent.DISCONNECTED,handlers.disconnect);
        connection.on(ControlEvent.ERROR,() => {});
        try {
            const state = await connection.connect();
            if (signal?.aborted) { close(); throw new Error('stopped'); }
            const info=state.roomInfo ?? {};
            return {roomId:state.roomId, startTime:info.start_time ?? info.startTime, close};
        } catch(error) {
            close();
            throw error;
        }
    };
}

export async function probeLive({ connect, marker, notify=report, signal, timeoutMs=90000 }) {
    if (!/^DKHLX-[A-F0-9]{8}$/.test(marker)) throw new Error('Mã thử không hợp lệ.');
    const ctrl = new AbortController();
    const cancel = () => ctrl.abort();
    let packet;
    let connected;
    let resolveResult;
    let settled=false;
    const result = new Promise(resolve => {resolveResult=resolve;});
    function finish(value) {
        if(settled)return;
        settled=true;
        ctrl.abort();
        resolveResult(value);
    }
    function verify() {
        if(!connected || !packet)return;
        const room=id(connected.roomId);
        if(room && normalizeCommunityChat(packet,room,'QA')) finish('received');
    }
    const onStop = () => finish('stopped');
    signal?.addEventListener('abort',onStop,{once:true});
    if(signal?.aborted) onStop();
    const timer=setTimeout(()=>finish('timeout'),timeoutMs);
    try {
        const opening = Promise.resolve().then(()=>connect({
            chat:data=>{
                if(data?.comment?.trim?.()!==marker || settled)return;
                // Hold only the deliberately submitted test message, and only in memory.
                packet=data;
                verify();
            },
            end:()=>finish('ended'),
            disconnect:()=>finish('disconnected')
        },ctrl.signal)).then(live=>{
            if(settled){live.close?.();return 'stopped';}
            connected=live;
            notify('Đã nối LIVE. Gửi bình luận '+marker+' từ tài khoản thử.');
            verify();
            return result;
        }).catch(error=>{
            if(settled)return result;
            if(signingLimited(error))return 'limited';
            return error.name==='UserOfflineError'?'offline':'unavailable';
        });
        return await Promise.race([opening,result]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort',onStop);
        cancel();
        connected?.close?.();
        packet=undefined;
    }
}

function anonymousSigning() {
    delete process.env.EULER_API_KEY;
    delete process.env.SIGN_API_KEY;
    delete process.env.SIGN_API_URL;
    delete process.env.TIKTOKLIVE_SIGN_API_KEY;
    delete process.env.WHITELIST_AUTHENTICATED_SESSION_ID_HOST;
    process.env.SIGN_SERVER_MESSAGE_DISABLED = '1';
    process.env.WS_CONNECT_TIMEOUT_MS = '15000';
}

async function runProbe(username) {
    anonymousSigning();
    const connect=await source(username,resolve(process.env.DKHLX_COMMUNITY_MODULE));
    const input=createInterface({input:process.stdin});
    const ctrl=new AbortController();
    const stop=()=>ctrl.abort();
    input.on('line',line=>{if(line==='stop')stop();});
    input.on('close',stop);
    try {
        const outcome=await probeLive({connect,marker:process.env.DKHLX_TEST_MARKER,signal:ctrl.signal});
        const messages={
            received:'Đạt · Đã nhận đúng bình luận thử từ phiên LIVE.',
            timeout:'Hết 90 giây. Chưa nhận được mã thử.',
            offline:'Kênh chưa phát LIVE. Hãy mở LIVE trên điện thoại trước.',
            ended:'Phiên LIVE đã kết thúc trước khi nhận được mã.',
            disconnected:'Đã ngắt kết nối trước khi nhận được mã.',
            limited:'Euler Stream đang giới hạn yêu cầu. Hãy thử lại sau.',
            unavailable:'Chưa kết nối được với nguồn LIVE. Kiểm tra @username và thử lại.',
            stopped:'Đã dừng thử.'
        };
        report(messages[outcome]||messages.unavailable);
    } finally {input.close();}
}

async function main() {
    const env=process.env;
    const username=handle(env.DKHLX_COMMUNITY_USERNAME);
    if (!/^[a-z0-9._]{1,24}$/.test(username)) throw new Error('Username không hợp lệ.');
    if (process.argv.includes('--probe')) return runProbe(username);
    if (env.DKHLX_COMMUNITY_APPROVED !== '1') throw new Error('Connector đang tắt. Cần xác nhận phạm vi sử dụng và chi phí.');
    const token=env.DKHLX_CONNECTOR_TOKEN;
    const base=new URL(env.DKHLX_CONNECTOR_ORIGIN);
    if (base.protocol!=='https:' || base.pathname!=='/' || base.username || base.password || base.search || base.hash ||
        !/^[a-f0-9]{32}\.[a-f0-9]{64}$/i.test(token??'')) throw new Error('Kiểm tra HTTPS và credential của kênh.');
    anonymousSigning();
    const post=withIntake(base.origin,token,'DKHLX từ chối yêu cầu.');
    const channel=await post('channel');
    if (handle(channel.username)!==username) throw new Error('Credential thuộc kênh khác trong DKHLX.');
    const dir=resolve(env.DKHLX_COMMUNITY_SPOOL,createHash('sha256').update(base.origin+'/'+channel.id).digest('hex'));
    mkdirSync(dir,{recursive:true});
    const lock=join(dir,'capture.lock');
    try { writeFileSync(lock,String(process.pid),{flag:'wx'}); } catch { throw new Error('Kênh đang chạy hoặc còn khóa sau lần thoát bất thường.'); }
    const ctrl=new AbortController();
    const input=createInterface({input:process.stdin});
    const stop=()=>ctrl.abort();
    input.on('line',line=>{if(line==='stop')stop();});
    input.on('close',stop);
    process.once('SIGINT',stop);
    process.once('SIGTERM',stop);
    try {
        const connect=await source(username,resolve(env.DKHLX_COMMUNITY_MODULE));
        for (let attempt=0;attempt<4 && !ctrl.signal.aborted;attempt++) {
            report('Đang kết nối @'+username);
            try {
                const result=await receiveRoom({connect,post,directory:dir,binding:base.origin+'/'+channel.id,origin:'Authorized',signal:ctrl.signal});
                if (result==='ended' || result==='ended-with-errors') {
                    report(result==='ended'?'Phiên đã kết thúc. Đã đồng bộ.':'Phiên đã kết thúc. Còn sự kiện lỗi trong hàng đợi.');
                    return;
                }
                if (result==='stopped' || result==='upload-paused') return;
            } catch(error) {
                if(ctrl.signal.aborted) return;
                if(signingLimited(error)) { report('Euler Stream đã giới hạn yêu cầu. Kênh dừng tự thử lại.');return; }
                if (error.status || error.message==='spool-error') throw error;
                report(error.name==='UserOfflineError'?'Kênh chưa phát LIVE.':'Mất kết nối nguồn LIVE.');
            }
            if (attempt<3) await delay(75000+attempt*30000,undefined,{signal:ctrl.signal});
        }
        if (!ctrl.signal.aborted) report('Đã dừng thử lại. Có thể chọn kênh để kết nối lại.');
    } finally {
        ctrl.abort();
        input.close();
        unlinkSync(lock);
    }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
    main().catch(error=>{
        if (error.name==='AbortError') return;
        if (error.status) report('DKHLX trả HTTP '+error.status+'. Kiểm tra quyền, kênh và trạng thái triển khai.');
        else if (/^(Username|Credential|Connector|Kiểm tra|Kênh|Bản connector)/.test(error.message)) report(error.message);
        else report('Không thể tiếp tục. Kiểm tra cấu hình, quyền ghi và trạng thái hàng đợi.');
        process.exitCode=1;
    });
}
