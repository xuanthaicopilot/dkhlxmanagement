// TikFinity Desktop Event API. Node 24, no npm packages.
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const endpoint='ws://127.0.0.1:21213/';
const kinds={chat:'Comment',follow:'Follow',share:'Share',gift:'Gift',like:'Like',member:'Join'};
const stable=value=>typeof value==='string' && value.trim().length>0 && value.length<=160 ? value : '';
function timestamp(raw) {
    if(raw===undefined || raw===null)return null;
    const n=Number(raw);
    const date=new Date(Number.isFinite(n)?(n<1e12?n*1000:n):raw);
    return Number.isFinite(date.valueOf()) && date.getUTCFullYear()>=2020 && date.valueOf()<=Date.now()+300000 ? date.toISOString():null;
}
export function normalize(raw, room, origin) {
    if(typeof raw!=='string' || raw.length>262144)return null;
    // Preserve lexical IDs even when TikFinity serializes a 64-bit integer as a JSON number.
    const p=JSON.parse(raw, (key,v,ctx)=>typeof v==='number' && /^(?:id|uid|userId|msgId|messageId|roomId)$/i.test(key)?ctx.source:v);
    const d=p?.data,k=kinds[p?.event];
    if(!k || !d || typeof d!=='object')return null;
    if([p,d,d.user].some(x=>x && (x.isTest || x.isMock || x.isPreview || x.isNpc || x.isSynthetic || /mock|preview|simulat|fixture|npc/i.test(String(x.source||'')))))return null;
    const user=d.user||{}, common=d.common||{};
    const eventRoom=stable(d.roomId??common.roomId??p.roomId);
    if(!eventRoom || eventRoom!==room)return null;
    const sourceEventId=stable(d.msgId??common.msgId??d.messageId);
    const externalUserId=stable(user.userId??user.id??d.userId??d.uid);
    const occurredAt=timestamp(d.createTime??common.createTime??d.timestamp);
    const content=k==='Comment'?d.comment??d.content:'';
    if(!sourceEventId || !occurredAt || k==='Comment' && (!externalUserId || typeof content!=='string' || !content.trim() || content.length>3000))return null;
    return {sourceEventId,externalUserId,kind:k,content,occurredAt,origin,
        username:String(user.uniqueId??d.uniqueId??'').slice(0,100),displayName:String(user.nickname??d.nickname??'').slice(0,160)};
}
export class Spool {
    constructor(path,binding) {
        this.db=new DatabaseSync(path);
        this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS Binding (Id INTEGER PRIMARY KEY, Target TEXT NOT NULL); CREATE TABLE IF NOT EXISTS Events (Id TEXT PRIMARY KEY, Payload TEXT NOT NULL, Attempts INTEGER DEFAULT 0, Due INTEGER DEFAULT 0, State TEXT DEFAULT 'Pending'); CREATE TABLE IF NOT EXISTS RoomStart (Id INTEGER PRIMARY KEY, StartedAt TEXT NOT NULL); CREATE TABLE IF NOT EXISTS Gaps (Id TEXT PRIMARY KEY, Started TEXT NOT NULL, Ended TEXT);");
        const prior=this.db.prepare('SELECT Target FROM Binding WHERE Id=1').get();
        if(prior && prior.Target!==binding){this.db.close();throw Error('Checkpoint belongs to another room or destination');}
        this.db.prepare('INSERT OR IGNORE INTO Binding VALUES(1,?)').run(binding);
    }
    accept(event) {
        const payload=JSON.stringify(event);
        const old=this.db.prepare('SELECT Payload FROM Events WHERE Id=?').get(event.sourceEventId);
        if(old){if(old.Payload!==payload)throw Error('Conflicting event ID');return;}
        if(this.db.prepare('SELECT COUNT(*) AS n FROM Events').get().n>=10000)throw Error('Queue full');
        this.db.prepare('INSERT INTO Events (Id,Payload) VALUES(?,?)').run(event.sourceEventId,payload);
    }
    gap(){this.db.prepare('INSERT INTO Gaps(Id,Started) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM Gaps WHERE Ended IS NULL)').run(randomUUID(),new Date().toISOString());}
    resume(){this.db.prepare('UPDATE Gaps SET Ended=? WHERE Ended IS NULL').run(new Date().toISOString());}
    due(limit=100){return this.db.prepare("SELECT * FROM Events WHERE State='Pending' AND Due<=? ORDER BY rowid LIMIT ?").all(Date.now(),limit);}
    complete(rows){const del=this.db.prepare('DELETE FROM Events WHERE Id=?');this.db.exec('BEGIN');try{for(const row of rows)del.run(row.Id);this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}}
    retry(rows,permanent=false){
        const update=this.db.prepare('UPDATE Events SET Attempts=?,Due=?,State=? WHERE Id=?');
        for(const r of rows){const n=r.Attempts+1;update.run(n,Date.now()+1000*Math.min(300,2**n),permanent||n>=8?'DeadLetter':'Pending',r.Id);}
    }
    replay(){this.db.exec("UPDATE Events SET Attempts=0,Due=0,State='Pending' WHERE State='DeadLetter'");}
}
export async function flush(spool,sessionId,post){
    const rows=spool.due();if(!rows.length)return;
    async function batch(slice){
        try{
            const result=await post('interactions/batch',{sessionId,events:slice.map(row=>JSON.parse(row.Payload))});
            if(result.accepted+result.duplicates!==slice.length)throw Error('Incomplete acknowledgement');
            spool.complete(slice);
        }catch(e){
            if([400,409,413].includes(e.status) && slice.length>1){
                const mid=Math.ceil(slice.length/2);await batch(slice.slice(0,mid));await batch(slice.slice(mid));return;
            }
            spool.retry(slice,e.status===400 || e.status===413);
        }
    }
    await batch(rows);
}
async function run(){
    if(process.argv.includes('--check')){
        await new Promise((resolve,reject)=>{const ws=new WebSocket(endpoint);const timer=setTimeout(()=>{ws.close();reject(Error('Timeout'));},4000);
            ws.onopen=()=>{clearTimeout(timer);ws.close();resolve();};ws.onerror=()=>{clearTimeout(timer);reject(Error('Desktop unavailable'));};});
        console.log('TikFinity Desktop Event API reachable');return;
    }
    const env=process.env;
    if(!['Approved','Sandbox'].includes(env.DKHLX_TIKFINITY_MODE))throw Error('Connector disabled');
    const origin=env.DKHLX_TIKFINITY_MODE==='Sandbox'?'QA':'Authorized';
    const server=new URL(env.DKHLX_CONNECTOR_ORIGIN);
    if(server.username || server.password || server.search || server.hash || server.pathname!=='/' ||
       (server.protocol!=='https:' && !(origin==='QA' && server.protocol==='http:' && server.hostname==='127.0.0.1')))throw Error('Invalid destination');
    const token=env.DKHLX_CONNECTOR_TOKEN,room=stable(env.DKHLX_LIVE_ROOM),startedAt=timestamp(env.DKHLX_LIVE_STARTED_AT);
    if(!token || !room || !startedAt || !env.DKHLX_SPOOL)throw Error('Missing adapter configuration');
    const binding=createHash('sha256').update(JSON.stringify([server.origin,token.split('.')[0],room,origin])).digest('hex');
    const spool=new Spool(env.DKHLX_SPOOL,binding);
    const recorded=spool.db.prepare('SELECT StartedAt FROM RoomStart WHERE Id=1').get()?.StartedAt;
    if (!recorded) spool.db.prepare('INSERT INTO RoomStart VALUES(1,?)').run(startedAt);
    const sessionStart=recorded||startedAt;
    if(process.argv.includes('--replay'))spool.replay();
    async function post(path,data){
        const res=await fetch(server.origin+'/api/intake/live/'+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'X-Request-Time':String(Math.floor(Date.now()/1000))},body:JSON.stringify(data)});
        if(!res.ok)throw Object.assign(Error('Intake HTTP '+res.status),{status:res.status});
        return res.json();
    }
    let stop=false,ws,sessionId=null,remoteRetry=1000;
    const halt=()=>{stop=true;ws?.close();};
    process.once('SIGINT',halt);process.once('SIGTERM',halt);
    async function upload(){
        while(!stop){
            try{
                if(!sessionId)sessionId=(await post('sessions',{externalRoomId:room,startedAt:sessionStart})).id;
                for(const gap of spool.db.prepare('SELECT * FROM Gaps WHERE Ended IS NOT NULL LIMIT 10').all()){
                    await post('sessions/'+sessionId+'/gaps',{externalId:gap.Id,startedAt:gap.Started,endedAt:gap.Ended});
                    spool.db.prepare('DELETE FROM Gaps WHERE Id=?').run(gap.Id);
                }
                await flush(spool,sessionId,post);remoteRetry=1000;
            }catch(e){if(e.status===404)sessionId=null;remoteRetry=Math.min(30000,remoteRetry*2);}
            await delay(remoteRetry);
        }
    }
    const input=process.stdin.isTTY?null:createInterface({input:process.stdin});
    input?.on('line',line=>{if(line==='stop')halt();});
    const uploading=upload();let retry=1000;
    try{
        while(!stop){
            spool.gap();
            await new Promise(resolve=>{
                ws=new WebSocket(endpoint);
                ws.onopen=()=>{spool.resume();retry=1000;console.log('TikFinity Desktop connected');};
                ws.onmessage=({data})=>{
                    try{const e=normalize(data,room,origin);if(e && e.occurredAt>=sessionStart)spool.accept(e);}
                    catch(err){if(err instanceof SyntaxError)return;console.error('Local spool requires attention');halt();}
                };
                ws.onerror=()=>ws.close();
                ws.onclose=()=>{spool.gap();resolve();};
            });
            if(!stop)await delay(retry);
            retry=Math.min(30000,retry*2);
        }
    }finally{stop=true;input?.close();await uploading;spool.db.close();}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)run().catch(e=>{
    console.error(e.message==='Desktop unavailable'?'TikFinity Desktop unavailable on loopback 21213':'TikFinity connector unavailable. Check configuration, Event API and local queue.');
    process.exitCode=1;
});
