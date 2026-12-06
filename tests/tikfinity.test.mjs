import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { normalize, Spool, flush } from '../connector/tikfinity.mjs';

const at=Math.floor(Date.now()/1000)-1;
const long='9876543210987654321';
const raw='{"event":"chat","data":{"roomId":"room","createTime":'+at+',"msgId":'+long+',"userId":'+long+',"uniqueId":"nickname","comment":" học phí? "}}';
test('Desktop envelope preserves 64-bit identity, event ID and original content',()=>{
    const e=normalize(raw,'room','QA');
    assert.equal(e.externalUserId,long);assert.equal(e.sourceEventId,long);assert.equal(e.content,' học phí? ');
    assert.equal(e.occurredAt,new Date(at*1000).toISOString());
    for(const [left,right] of [['"userId"','"unrelated"'],['"msgId"','"unrelated"'],['"room"','"other"'],['"chat"','"preview"'],['"uniqueId":','"isTest":true,"uniqueId":']])
        assert.equal(normalize(raw.replace(left,right),'room','QA'),null);
});
test('Persistent spool survives a failed acknowledgement, rejects conflicting IDs and isolates bad rows',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'dkhlx-spool-'));const path=join(dir,'qa.db');
    try{
        let s=new Spool(path,'qa');const e=normalize(raw,'room','QA');s.accept(e);s.accept(e);
        assert.throws(()=>s.accept({...e,content:'changed'}));
        await flush(s,1,async()=>{throw Object.assign(Error(),{status:503});});s.db.close();
        assert.throws(()=>new Spool(path,'other'));
        s=new Spool(path,'qa');assert.equal(s.db.prepare('SELECT Attempts FROM Events').get().Attempts,1);
        s.db.exec('UPDATE Events SET Due=0');s.accept({...e,sourceEventId:'bad'});s.gap();s.gap();s.resume();
        assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM Gaps WHERE Ended IS NOT NULL').get().n,1);
        await flush(s,1,async(_,b)=>{if(b.events.some(x=>x.sourceEventId==='bad'))throw Object.assign(Error(),{status:400});return {accepted:0,duplicates:b.events.length};});
        assert.equal(s.db.prepare('SELECT State FROM Events').get().State,'DeadLetter');
        s.replay();await flush(s,1,async()=>({accepted:1,duplicates:0}));assert.equal(s.due().length,0);s.db.close();
    }finally{rmSync(dir,{recursive:true,force:true});}
});
