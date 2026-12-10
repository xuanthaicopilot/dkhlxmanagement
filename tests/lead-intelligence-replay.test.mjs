import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, open, readdir, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

test('isolated SQLite migration, replay validation, permissions and persistent playback', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'dkhlx-replay-'));
    const dll = process.env.DKHLX_TEST_DLL || join('bin', 'Release', 'net10.0', 'DKHLX.Web.dll');
    const socket = createServer();
    socket.listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const base = 'http://127.0.0.1:' + socket.address().port;
    await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
    const env = { ...process.env, DataDir: dataDir, ASPNETCORE_ENVIRONMENT: 'Development',
        ASPNETCORE_URLS: base, Bootstrap__Password: 'Qa!9' + randomBytes(20).toString('hex'),
        LIVE_REPLAY_IMPORT_ENABLED: 'true', TRANSCRIPTION_ENABLED: 'true', Transcription__Fixture: 'true',
        CONVERSATION_MATCHING_ENABLED: 'true', AI_TAGGING_ENABLED: 'true', LEAD_SCORING_ENABLED: 'true',
        CUSTOMER_CARE_AUTOMATION_ENABLED: 'true', LiveReplay__StorageMiB: '128',
        LeadIntelligence__AreaReviewSla__Minutes: '15',
        Logging__EventLog__LogLevel__Default: 'None' };
    let server;
    let logs = '';
    async function start() {
        server = spawn('dotnet', [dll], { cwd: 'src/DKHLX.Web', env, stdio: ['ignore', 'pipe', 'pipe'] });
        for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { logs += data; });
        for (let i = 0; i < 100 && server.exitCode === null; i++) {
            const health = await fetch(base + '/health', { headers: { Connection: 'close' } }).catch(() => null);
            if (health?.ok) return;
            await delay(150);
        }
        throw new Error('Test host failed to start: ' + logs);
    }
    async function stop() {
        if (server?.exitCode === null && server.signalCode === null) {
            const exited = once(server, 'exit');
            server.kill();
            await exited;
        }
    }
    function client() {
        const cookies = new Map();
        return async (path, { headers, ...options } = {}) => {
            const response = await fetch(base + path, { ...options, redirect: 'manual',
                headers: { Connection: 'close', ...headers, Cookie: Array.from(cookies.values()).join('; ') } });
            for (const entry of response.headers.getSetCookie()) {
                const cookie = entry.split(';')[0];
                cookies.set(cookie.split('=')[0], cookie);
            }
            return response;
        };
    }
    async function login(request, username) {
        const page = await (await request('/Login')).text();
        const token = page.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/)[1];
        assert.equal((await request('/Login', { method: 'POST',
            body: new URLSearchParams({ Username: username, Password: env.Bootstrap__Password,
                __RequestVerificationToken: token }) })).status, 302);
        return (await (await request('/')).text()).match(/data-csrf="([^"]+)"/)[1];
    }
    try {
        await start();
        await stop();
        const sqlite = new DatabaseSync(join(dataDir, 'dkhlx.db'));
        try {
            sqlite.exec(`
                PRAGMA wal_checkpoint(TRUNCATE);
                INSERT INTO LiveChannels(Id, ChannelExternalId, Username, DisplayName, Enabled)
                VALUES (1, 'qa', 'qa', 'QA', 1);
                INSERT INTO LiveSessions(Id, LiveChannelId, ExternalRoomId, StartedAt, EndedAt)
                VALUES (1, 1, 'ended', '2026-01-01 00:00:00', '2026-01-01 00:05:00'),
                       (2, 1, 'live', '2026-01-01 00:00:00', NULL);
                PRAGMA wal_checkpoint(TRUNCATE);
            `);
        } finally { sqlite.close(); }
        for (const backup of ['before.db', 'rerun.db']) {
            execFileSync('dotnet', [dll, 'migrate-live-replay', join(dataDir, backup), '--confirm-offline'],
                { cwd: 'src/DKHLX.Web', env });
        }
        const restoreDir = join(dataDir, 'restore-check');
        execFileSync('dotnet', [dll, 'restore', join(dataDir, 'before.db'), '--confirm-offline'],
            { cwd: 'src/DKHLX.Web', env: { ...env, DataDir: restoreDir } });
        const restored = new DatabaseSync(join(restoreDir, 'dkhlx.db'), { readOnly: true });
        try {
            assert.equal(restored.prepare('SELECT COUNT(*) AS total FROM LiveSessions').get().total, 2);
            assert.equal(restored.prepare("SELECT 1 FROM sqlite_master WHERE name='LeadIntelligenceReplayV1'").get(), undefined);
        } finally { restored.close(); }
        await start();
        const admin = client();
        const csrf = await login(admin, 'admin');
        const url = '/api/live/sessions/1/replays';
        const wave = Buffer.alloc(16044);
        wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4);
        wave.write('WAVEfmt ', 8); wave.writeUInt32LE(16, 16);
        wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
        wave.writeUInt32LE(8000, 24); wave.writeUInt32LE(16000, 28);
        wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34);
        wave.write('data', 36); wave.writeUInt32LE(16000, 40);
        const post = (path, body = wave, token = csrf) => admin(path, { method: 'POST', body,
            headers: { 'Content-Type': 'audio/wav', ...(token ? { 'X-CSRF-TOKEN': token } : {}) } });
        assert.equal((await client()(url)).status, 401);
        assert.equal((await post(url + '?offsetMs=1', wave, '')).status, 400);
        assert.equal((await post('/api/live/sessions/2/replays?offsetMs=1')).status, 409);
        assert.equal((await post(url + '?offsetMs=299500')).status, 400);
        assert.equal((await post(url + '?offsetMs=1', Buffer.alloc(128))).status, 400);
        const larger = Buffer.alloc(1600044);
        wave.copy(larger, 0, 0, 44);
        larger.writeUInt32LE(larger.length - 8, 4);
        larger.writeUInt32LE(larger.length - 44, 40);
        const largeResult = await post(url + '?offsetMs=200000', larger);
        assert.equal(largeResult.status, 200, await largeResult.clone().text());
        const longReplay = (await largeResult.json()).id;
        const result = await post(url + '?offsetMs=500');
        assert.equal(result.status, 200, await result.clone().text());
        const first = await result.json();
        assert.equal(first.durationMs, 1000);
        assert.equal(first.duplicate, false);
        const filler = join(dataDir,'live-replay','quota-fixture.wav');
        const sparse = await open(filler,'wx');
        try { await sparse.truncate(128*1024*1024 - wave.length - larger.length); } finally { await sparse.close(); }
        const different = Buffer.from(wave); different[44]=1;
        assert.equal((await post(url+'?offsetMs=500',different)).status,507);
        const repeat = await (await post(url + '?offsetMs=500')).json();
        assert.equal(repeat.id, first.id);
        assert.equal(repeat.duplicate, true);
        await unlink(filler);
        assert.equal((await readdir(join(dataDir, 'live-replay'))).length, 2);
        assert.equal((await (await admin(url)).json()).length, 2);
        assert.equal((await admin('/api/live/sessions/2/replays/' + first.id)).status, 404);
        assert.equal((await client()(url + '/' + first.id)).status, 401);
        assert.equal((await admin('/api/admin/users', { method: 'POST',
            headers: { 'X-CSRF-TOKEN': csrf, 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'qaadvisor', displayName: 'QA', password: env.Bootstrap__Password,
                role: 'Advisor' }) })).status, 200);
        const advisor = client();
        await login(advisor, 'qaadvisor');
        assert.equal((await advisor(url + '/' + first.id)).status, 403);
        await stop();
        await start();
        const playback = await admin(url + '/' + first.id, { headers: { Range: 'bytes=0-43' } });
        assert.equal(playback.status, 206);
        assert.deepEqual(Buffer.from(await playback.arrayBuffer()), wave.subarray(0, 44));
        const transcription = '/api/live/sessions/1/transcription';
        const jobPath = transcription + '/' + first.id;
        const enqueue = path => admin(path, { method: 'POST', headers: { 'X-CSRF-TOKEN': csrf } });
        assert.equal((await enqueue('/api/live/sessions/2/transcription/' + first.id)).status, 404);
        assert.equal((await (await enqueue(jobPath)).json()).duplicate, false);
        assert.equal((await (await enqueue(jobPath)).json()).duplicate, true);
        let jobs;
        for (let i = 0; i < 100; i++) {
            const status = await admin(transcription);
            assert.equal(status.status, 200);
            jobs = (await status.json()).jobs;
            if (jobs[0]?.status === 'COMPLETED') break;
            await delay(150);
        }
        assert.equal(jobs[0]?.status, 'COMPLETED', JSON.stringify(jobs));
        assert.equal(jobs[0].nextOffsetMs, 1000);
        const segments = await (await admin(jobPath + '/segments')).json();
        assert.equal(segments.length, 1);
        assert.equal(segments[0].startMs, 540);
        assert.equal(segments[0].endMs, 1300);
        assert.equal(segments[0].text, 'Học bằng A1');
        assert.equal((await advisor(jobPath + '/segments')).status, 403);
        const json = (path, body, method = 'POST') => admin(path, { method,
            headers: { 'X-CSRF-TOKEN': csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const confirmEnd='/api/live/sessions/2/confirm-end';
        const recovery={roomId:'live',endedAt:'2026-01-01T00:10:00Z',evidence:'Fixture: operator checked original replay'};
        assert.equal((await json(confirmEnd,{...recovery,roomId:'wrong'})).status,409);
        assert.equal((await json(confirmEnd,{...recovery,endedAt:'2026-01-01T00:10:00'})).status,400);
        assert.equal((await json(confirmEnd,{...recovery,endedAt:new Date(Date.now()+60000).toISOString()})).status,400);
        assert.equal((await json(confirmEnd,{...recovery,endedAt:'2025-01-01T00:10:00Z'})).status,400);
        assert.equal((await advisor(confirmEnd,{method:'POST'})).status,403);
        const confirmations=await Promise.all([json(confirmEnd,recovery),json(confirmEnd,recovery)]);
        assert.deepEqual((await Promise.all(confirmations.map(r=>r.json()))).map(x=>x.duplicate).sort(),[false,true]);
        assert.equal((await json(confirmEnd,{...recovery,endedAt:'2026-01-01T00:12:00Z'})).status,409);
        assert.equal((await post('/api/live/sessions/2/replays?offsetMs=10')).status,200);
        const leadResponse = await json('/api/leads', { name: 'QA Lead', phone: '0900000001', service: 'A1', source: 'QA' });
        assert.equal(leadResponse.status, 200, await leadResponse.clone().text());
        const lead = await leadResponse.json();
        const fixtures = new DatabaseSync(join(dataDir, 'dkhlx.db'));
        try {
            fixtures.exec(`
                INSERT INTO IntegrationClients(Id,LiveChannelId,Name,Scopes,KeyHash,Enabled,CreatedAt,ExpiresAt)
                VALUES ('qa',1,'QA','','',0,'2026-01-01','2026-01-01');
            `);
            fixtures.prepare(`
                INSERT INTO LiveInteractions(Id,LiveSessionId,ClientId,SourceEventId,ExternalUserId,Username,DisplayName,
                    Kind,Content,OccurredAt,ReceivedAt,ContactId,LeadId,State,Attempts,NextAttemptAt,ErrorCode,Reason,
                    CreatedContact,CreatedLead,Answered)
                VALUES (100,1,'qa','qa-comment','qa-user','qa_user','QA','Comment',
                    'Học bằng A1 giá bao nhiêu, 0900000001','2026-01-01 00:00:00','2026-01-01 00:00:00',
                    ?,?,'Processed',0,'2026-01-01 00:00:00','','',0,0,0)
            `).run(lead.contactId, lead.id);
            fixtures.prepare(`
                INSERT INTO LeadTranscriptionJobV1(ReplayId,Status,NextOffsetMs,Attempts,ReadyAt,LeaseUntil,LeaseToken,ModelVersion)
                VALUES (?,'RUNNING',90000,1,0,0,'expired','qa-fixture-v1')
            `).run(longReplay);
        } finally { fixtures.close(); }
        const conversation = '/api/live/sessions/1/conversation/' + segments[0].id;
        const proposed = await admin(conversation);
        assert.equal(proposed.status, 200, await proposed.clone().text());
        assert.equal((await proposed.json()).proposals[0].id, 100);
        const review = { status: 'CONFIRMED', reason: 'Dẫn chứng QA' };
        assert.equal((await json(conversation + '/101', review, 'PUT')).status, 404);
        assert.equal((await json(conversation + '/100', review, 'PUT')).status, 200);
        assert.equal((await json(conversation + '/100', review, 'PUT')).status, 409);
        const muse = '/api/live/sessions/1/muse';
        const batchResponse = await json(muse, { leadIds: [lead.id] });
        assert.equal(batchResponse.status, 200, await batchResponse.clone().text());
        const batch = await batchResponse.json();
        assert.doesNotMatch(JSON.stringify(batch), /0900000001|qa_user/);
        const resultBody = { taxonomy: batch.taxonomy,
            results: [{ subject: batch.customers[0].subject, tags: ['PRICE_QUESTION'], evidenceIds: [100] }] };
        const importPath = muse + '/' + batch.batchId;
        assert.equal((await json(importPath + '/preview', resultBody)).status, 200);
        assert.equal((await json(importPath, { ...resultBody,
            results: [{ ...resultBody.results[0], evidenceIds: [101] }] })).status, 400);
        assert.equal((await (await json(importPath, resultBody)).json()).added, 1);
        assert.equal((await (await json(importPath, resultBody)).json()).added, 0);
        assert.equal((await json(importPath + '/' + lead.id + '/review', { status: 'APPROVED' }, 'PUT')).status, 200);
        const intel = '/api/leads/' + lead.id + '/intelligence';
        const scoreInput = { evidenceId: 100, intent: 4, readiness: 3, daysUntilService: 7,
            travelConfirmed: true, phoneVerified: false };
        const previewScore = await json(intel + '/score?preview=true', scoreInput);
        assert.equal((await previewScore.json()).total, 92);
        assert.equal((await (await admin(intel)).json()).history.length, 0);
        const scored = await json(intel + '/score', scoreInput);
        assert.equal(scored.status, 200, await scored.clone().text());
        assert.equal((await scored.json()).total, 92);
        assert.equal((await json(intel + '/score', scoreInput)).status, 200);
        const lead360 = await (await admin(intel)).json();
        assert.equal(lead360.history.length, 1);
        assert.equal(lead360.conversation[0].commentId, 100);
        assert.equal(lead360.insights[0].result.tags[0], 'PRICE_QUESTION');
        const center = '/api/lead-intelligence?grade=HOT&session=1&phone=yes';
        assert.equal((await (await admin(center)).json())[0].leadId, lead.id);
        assert.deepEqual(await (await advisor(center)).json(), []);
        const batchScore = '/api/lead-intelligence/recalculate';
        const batchInput = { leadIds: [lead.id, 999999], preview: true };
        const batchPreview = await json(batchScore, batchInput);
        assert.equal(batchPreview.status, 200, await batchPreview.clone().text());
        assert.deepEqual((await batchPreview.json()).results.map(r => r.status), ['SCORED', 'NO_VALID_EVIDENCE']);
        assert.equal((await json(batchScore, { ...batchInput, preview: false })).status, 200);
        const csvPath = '/api/lead-intelligence/scores.csv?grade=HOT&session=1';
        const csv = await json(csvPath, { reason: 'QA export' });
        assert.equal(csv.status, 200, await csv.clone().text());
        assert.match(await csv.text(), /"92","HOT"/);
        const unauthorizedCsv = await advisor(csvPath, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'QA' }) });
        assert.equal(unauthorizedCsv.status, 403);
        assert.equal((await advisor(intel)).status, 404);
        const mutate = fn => { const h = new DatabaseSync(join(dataDir,'dkhlx.db')); try {return fn(h);} finally{h.close();} };
        const history = async () => (await (await admin(intel)).json()).history;
        const submitPermission=state=>json('/api/leads/'+lead.id+'/permission',{channel:'Điện thoại',purpose:'Consultation',state,evidence:'QA'});
        const hotRule=await (await json('/api/automations',{name:'HOT QA',trigger:'ConsentGranted',condition:'Hot',mode:'ApprovalRequired',enabled:true})).json();
        mutate(db=>db.prepare("UPDATE Leads SET Grade='Hot' WHERE Id=?").run(lead.id));
        assert.equal((await submitPermission('Granted')).status,200);
        const runId=mutate(db=>db.prepare("SELECT Id FROM FollowUpExecutions WHERE RuleId=? AND Result='AwaitingApproval'").get(hotRule.id)).Id;
        const approve='/api/automations/executions/'+runId+'/approve';
        const outside={...scoreInput,travelConfirmed:false,preferredArea:'Hà Nội',travelUnavailable:true};
        assert.equal((await (await json(intel+'/score',outside)).json()).eligibility,'OUT_OF_SERVICE_AREA');
        assert.equal((await json(approve,{})).status,400);
        assert.equal((await submitPermission('Granted')).status,200);
        assert.equal(mutate(db=>db.prepare("SELECT count(*) AS n FROM FollowUpExecutions WHERE RuleId=?").get(hotRule.id)).n,1);
        assert.equal((await (await json(intel+'/score?preview=true',{...outside,preferredArea:'Bình Dương'})).json()).eligibility,'ELIGIBLE');
        for (const svc of ['Cấp đổi GPLX','Cấp mất GPLX','Cấp lại GPLX']) {
            mutate(db=>db.prepare('UPDATE Leads SET Service=? WHERE Id=?').run(svc,lead.id));
            assert.equal((await (await json(intel+'/score?preview=true',outside)).json()).eligibility,'ELIGIBLE');
        }
        mutate(db=>db.prepare("UPDATE Leads SET Service='A1' WHERE Id=?").run(lead.id));
        const locationUnknown = { ...scoreInput, travelConfirmed: false };
        assert.equal((await json(intel + '/score', locationUnknown)).status, 200);
        assert.equal((await json(intel + '/score', locationUnknown)).status, 200);
        const care = await (await admin('/api/lead-intelligence?care=OPEN')).json();
        assert.equal(care[0].leadId, lead.id);
        const reviewTasks=()=>mutate(db=>db.prepare("SELECT Id,Version,State,Done FROM Activities WHERE SourceKey LIKE 'lead-intelligence/%' ORDER BY Id").all());
        const act=(task,action,extra={})=>json('/api/activities/'+task.Id+'/action',{version:task.Version,action,reason:'QA',...extra});
        assert.equal((await act(reviewTasks()[0],'Cancel')).status,200);
        const recreate=await Promise.all([json(intel+'/score',locationUnknown),json(intel+'/score',locationUnknown)]);
        assert.deepEqual(recreate.map(r=>r.status),[200,200]); assert.equal(reviewTasks().length,2);
        assert.equal((await act(reviewTasks()[1],'Wait',{reviewAt:new Date(Date.now()+86400000).toISOString()})).status,200);
        const consent = { channel: 'Điện thoại', purpose: 'Consultation', state: 'Withdrawn', evidence: 'QA' };
        const withdrawn = await json('/api/leads/' + lead.id + '/permission', consent);
        assert.equal(withdrawn.status, 200, await withdrawn.clone().text());
        const withdrawnScore = await json(intel + '/score', { ...locationUnknown, phoneVerified: true });
        assert.equal((await withdrawnScore.json()).doNotContact, true);
        const tasks = new DatabaseSync(join(dataDir, 'dkhlx.db'), { readOnly: true });
        try {
            const rows = tasks.prepare("SELECT State, Done, DueAt FROM Activities WHERE SourceKey LIKE 'lead-intelligence/%'").all();
            assert.equal(rows.length, 2);
            assert.equal(rows[1].State,'Cancelled');
            assert.equal(rows[0].State, 'Done');
            assert.equal(rows[0].Done, 1);
            assert.ok(Date.parse(rows[0].DueAt.replace(' ', 'T') + 'Z') > Date.now());
            assert.equal(tasks.prepare("SELECT COUNT(*) AS Count FROM AuditLogs WHERE Action='ExportCsv' AND Entity='LeadIntelligence'").get().Count, 1);
        } finally { tasks.close(); }
        assert.equal((await act(reviewTasks()[1],'Reopen')).status,400);
        assert.equal((await submitPermission('Granted')).status,200);
        assert.equal((await json(intel+'/score',locationUnknown)).status,200);
        assert.equal(reviewTasks().filter(x=>!x.Done).length,1);
        // A legacy 30-day assessment was taken 25 days ago, followed by a later hourly refresh.
        await json(intel+'/score',{...locationUnknown,daysUntilService:30});
        mutate(db=>db.exec(`
            UPDATE LeadIntelligenceScoreV1 SET CreatedAtUtc=strftime('%Y-%m-%dT%H:%M:%fZ','now','-25 days'),
             Payload=json_remove(Payload,'$.serviceTargetDate') WHERE Id=(SELECT max(Id) FROM LeadIntelligenceScoreV1);
            INSERT INTO LeadIntelligenceScoreV1(LeadId,EvidenceId,Payload,Total,CreatedAtUtc)
              SELECT LeadId,EvidenceId,Payload,Total,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM LeadIntelligenceScoreV1 ORDER BY Id DESC LIMIT 1;`));
        assert.equal((await json(batchScore,{leadIds:[lead.id],preview:false})).status,200);
        assert.equal((await history())[0].score.readiness,20);
        const oldScores = new DatabaseSync(join(dataDir, 'dkhlx.db'));
        try {
            oldScores.exec(`
                UPDATE LeadIntelligenceScoreV1 SET Total=Total+5,
                    Payload=json_set(Payload,'$.recency',5,'$.total',Total+5)
                WHERE Id=(SELECT MAX(Id) FROM LeadIntelligenceScoreV1);
            `);
        } finally { oldScores.close(); }
        const refresh = '/api/lead-intelligence/refresh-recency';
        assert.equal((await (await enqueue(refresh)).json()).updated, 1);
        assert.equal((await (await enqueue(refresh)).json()).updated, 0);
        assert.equal((await (await admin(intel)).json()).history[0].score.recency, 0);
        const thread = await (await json('/api/conversations',{leadId:lead.id,channelId:1,provider:'TikTok',externalId:'qa-private',evidence:'QA'})).json();
        // Another ended session and a recent eligible comment; likes, unprocessed comments
        // and a different lead do not refresh this lead even if its contact is the same.
        mutate(db=>{
            db.exec("INSERT INTO LiveSessions(Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt) VALUES(3,1,'recent',datetime('now','-230 hours'),datetime('now'))");
            const cols=db.prepare('PRAGMA table_info(LiveInteractions)').all().map(c=>c.name);
            const insert=(id,kind,state,hours,linked)=>{
                const overrides={Id:String(id),SourceEventId:"'edge-"+id+"'",LiveSessionId:"3",Kind:"'"+kind+"'",State:"'"+state+"'",
                    OccurredAt:"datetime('now','"+hours+" hours')",LeadId:linked===null?'NULL':String(linked)};
                db.exec('INSERT INTO LiveInteractions('+cols.join(',')+') SELECT '+cols.map(c=>overrides[c]??c).join(',')+' FROM LiveInteractions WHERE Id=100');
            };
            insert(101,'Like','Processed',-1,lead.id); insert(102,'Comment','Ignored',-1,lead.id); insert(103,'Comment','Processed',-1,null);
        });
        assert.equal((await (await enqueue(refresh)).json()).updated,0);
        mutate(db=>db.exec("UPDATE LiveInteractions SET State='Processed' WHERE Id=102"));
        assert.equal((await (await enqueue(refresh)).json()).updated,1);
        assert.equal((await history())[0].score.recency,5);
        assert.equal((await history())[0].evidenceId,100);
        mutate(db=>db.exec("UPDATE LiveInteractions SET OccurredAt=datetime('now','-220 hours') WHERE Id=102"));
        assert.equal((await (await enqueue(refresh)).json()).updated,1);
        assert.equal((await history())[0].score.recency,0);
        const addMessage=(direction,state,modifier)=>mutate(db=>db.prepare(`
            INSERT INTO Messages(ConversationId,ExternalId,Direction,Content,State,Sender,At,PhoneReview)
            VALUES (?,lower(hex(randomblob(8))),?,'QA',?,'test',datetime('now',?), '')`).run(thread.id,direction,state,modifier));
        addMessage('Inbound','Received','+1 hour'); addMessage('Outbound','Delivered','-1 hour');
        assert.equal((await (await enqueue(refresh)).json()).updated,0);
        for (const [hours,expected] of [[169,0],[167,2],[73,2],[71,4],[25,4],[23,5]]) {
            addMessage('Inbound','Received',`-${hours} hours`);
            await enqueue(refresh);
            const latest=(await history())[0];
            assert.equal(latest.score.recency,expected);
            assert.equal(latest.evidenceId,100);
            assert.equal((await (await enqueue(refresh)).json()).updated,0);
        }
        assert.equal((await (await json(intel+'/score?preview=true',scoreInput)).json()).recency,5);
        for (let i = 0; i < 100; i++) {
            const status = await (await admin(transcription)).json();
            jobs = status.jobs;
            if (jobs.find(j => j.replayId === longReplay)?.status === 'COMPLETED') break;
            await delay(150);
        }
        const recovered = jobs.find(j => j.replayId === longReplay);
        assert.equal(recovered.status, 'COMPLETED');
        assert.equal(recovered.nextOffsetMs, 100000);
        const templates = await (await admin('/api/templates')).json();
        const templateId = templates.find(t => t.service === 'A1' && t.active).id;
        const enrollment = await json('/api/enrollments', { leadId: lead.id, templateId, tuitionAgreed: 0 });
        assert.equal(enrollment.status, 200, await enrollment.clone().text());
        const report = await admin('/api/live/sessions/1/intelligence-report');
        assert.equal(report.status, 200, await report.clone().text());
        const metrics = await report.json();
        assert.equal(metrics.audioCoveredMs, 101000);
        assert.equal(metrics.processedAudioMs, 101000);
        assert.equal(metrics.review.confirmedCommentCount, 1);
        assert.equal(metrics.review.analyzedLeadCount, 1);
        assert.equal(metrics.review.pendingReviewLeadCount, 0);
        assert.equal(metrics.attributedLeads, 1);
        assert.equal(metrics.enrolledLeads, 1);
        assert.equal(metrics.conversionRate, 1);
        assert.equal((await (await admin('/api/live/sessions/3/intelligence-report')).json()).attributedLeads,0);
        mutate(db=>db.prepare("UPDATE Enrollments SET CreatedAt='2025-12-31' WHERE LeadId=?").run(lead.id));
        assert.equal((await (await admin('/api/live/sessions/1/intelligence-report')).json()).enrolledLeads,0);
        mutate(db=>db.prepare("UPDATE Enrollments SET CreatedAt='2026-01-01',Status='Cancelled' WHERE LeadId=?").run(lead.id));
        assert.equal((await (await admin('/api/live/sessions/1/intelligence-report')).json()).enrolledLeads,0);
    } catch (error) {
        throw new Error(error.message + "\n" + logs.slice(-4000), { cause: error });
    } finally {
        await stop();
        await rm(dataDir, { recursive: true, force: true });
    }
});
