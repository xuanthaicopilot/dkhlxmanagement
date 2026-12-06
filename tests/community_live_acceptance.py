"""Three simulated mobile broadcasts into real localhost DKHLX Release and SQLite."""
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time
from unittest.mock import patch

import windows_acceptance as qa


WORKER = r"""
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { receiveRoom } from './connector/community-live.mjs';
const {base, channels, folder} = JSON.parse(readFileSync(0, 'utf8'));
const now = Date.now() - 1000;
await Promise.all(channels.map(async (c,i)=>{
    const post = async (route,body)=>{
        const response = await fetch(base+'/api/intake/live/'+route,{
            method:body===undefined?'GET':'POST',
            headers:{Authorization:'Bearer '+c.token,'X-Request-Time':String(Math.floor(Date.now()/1000)),'Content-Type':'application/json'},
            body:body===undefined?undefined:JSON.stringify(body)
        });
        if(!response.ok) throw Object.assign(Error('Intake '+response.status),{status:response.status});
        return response.json();
    };
    const channel = await post('channel');
    if(channel.username!==c.name || channel.id!==c.id)throw Error('Unexpected credential channel');
    const roomId=String(3000000000+i);
    const result=await receiveRoom({
        post,directory:join(folder,c.name),binding:c.name,origin:'QA',notify:()=>{},
        connect:async handlers=>{
            for(let j=0;j<2;j++)handlers.chat({user:{userId:'9876543210987654321',nickname:c.name},
                common:{msgId:String(999000+j),roomId,createTime:String(now)},comment:'Học bằng A1 cho '+c.name});
            handlers.end();
            return {roomId,startTime:now-1000};
        }
    });
    if(result!=='ended')throw Error('Room failed to drain: '+result);
}));
"""


def acceptance(root):
    with qa.server(root):
        client = qa.api.Client()
        client.login("admin")
        channels = []
        for index in range(1,4):
            name = f"user{index:03}"
            channel_id = client.post("/live/channels", {
                "channelExternalId": name, "username": name, "displayName": name,
            })["id"]
            client.put(f"/live/channels/{channel_id}", {"enabled": True})
            app = client.post("/integrations/clients", {
                "channelId": channel_id, "name": "QA "+name, "days": 1, "scopes": ["live.events.write"],
            })
            channels.append({"id": channel_id, "name": name, "token": app["token"]})
        env = {**os.environ, "NODE_NO_WARNINGS": "1"}
        result = subprocess.run(["node", "--input-type=module", "-e", WORKER], cwd=qa.api.ROOT,
                                input=json.dumps({"base": qa.api.BASE, "channels": channels, "folder": str(root/"queue")}),
                                capture_output=True, encoding="utf-8", timeout=30, env=env)
        assert result.returncode == 0, result.stderr
        deadline = time.monotonic()+20
        while time.monotonic()<deadline:
            if client.get("/integrations/status")["pending"]==0:
                break
            time.sleep(.15)
        sessions = client.get("/live/sessions")
        assert len(sessions)==3
        assert all(s["comments"]==2 and s["newLeads"]==1 and s["endedAt"] for s in sessions), sessions
        with closing(sqlite3.connect(root/"data"/"dkhlx.db")) as db:
            rows = db.execute("""
                SELECT c.Username, COUNT(e.Id), COUNT(DISTINCT e.ContactId), COUNT(DISTINCT e.LeadId), MIN(e.Content)
                FROM LiveInteractions e JOIN LiveSessions s ON s.Id=e.LiveSessionId JOIN LiveChannels c ON c.Id=s.LiveChannelId
                GROUP BY c.Username ORDER BY c.Username
            """).fetchall()
        assert rows==[(c["name"],2,1,1,"Học bằng A1 cho "+c["name"]) for c in channels], rows
        print("PASS: real DKHLX Release accepted 3 scoped sessions, 6 fixture comments and 3 leads with correct channel isolation.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-community-qa-") as folder, patch.dict(os.environ,{
        "Live__Mode":"Sandbox", "Live__OwnerUsername":"admin",
    }):
        acceptance(Path(folder))
