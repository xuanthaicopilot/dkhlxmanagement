"""Real Release host/SQLite; fake loopback Ollama, synthetic customer comments ONLY."""
import json, os, sqlite3, tempfile, threading, time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
import windows_acceptance as qa

class Fake(BaseHTTPRequestHandler):
    calls=0
    def log_message(self,*args): pass
    def do_POST(self):
        assert self.path=="/api/chat"
        if self.headers.get("Transfer-Encoding")=="chunked":
            body=b""
            while True:
                n=int(self.rfile.readline().strip(),16)
                if not n:self.rfile.readline();break
                body+=self.rfile.read(n);self.rfile.readline()
        else:body=self.rfile.read(int(self.headers["Content-Length"]))
        request=json.loads(body)
        rows=json.loads(request["messages"][1]["content"])
        assert not any("0900009999" in r["text"] for r in rows)
        Fake.calls+=1
        row=rows[-1]; q=row["text"].split(";")[0]
        def fact(k,v): return dict(field=k,value=v,commentId=row["id"],quote=q)
        facts=[fact("service","loss" if "A1" in q else "exchange"),fact("intent","asking")]
        if "sai" in q: facts[1]["commentId"]=999999
        out=json.dumps(dict(message=dict(content=json.dumps(dict(facts=facts))))).encode()
        self.send_response(200);self.send_header("Content-Length",str(len(out)));self.end_headers();self.wfile.write(out)

def test(root,port):
    path=root/'data'/'dkhlx.db'
    def query(sql):
        with closing(sqlite3.connect(path)) as c:return c.execute(sql).fetchall()
    def wait(n):
        for _ in range(550):
            r=query("SELECT LeadId,Status,Reason FROM PostLiveAssessmentV1 ORDER BY LeadId")
            if len(r)>=n:return r
            time.sleep(.1)
        raise AssertionError("Timed out: "+str(r))
    with patch.dict(os.environ,dict(LEAD_SCORING_ENABLED="true",LIVE_REPLAY_IMPORT_ENABLED="true",
        PostLiveAI__Port=str(port),PostLiveAI__Model="synthetic",PostLiveAI__StartUtc="2025-01-01T00:00:00Z")):
        with qa.server(root) as env:
            a=qa.api.Client();a.login("admin")
            leads=[a.post("/leads",dict(name=f"QA giả {i}",phone=f"090000{i:04}",service=s,source="Website"))
                for i,s in enumerate(["Cấp đổi GPLX","A1","Cấp đổi GPLX","Cấp đổi GPLX","B số sàn","Cấp đổi GPLX"])]
        with closing(sqlite3.connect(path)) as c:c.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
        qa.backup_command(env,"migrate-live-replay",root/"before.db","--confirm-offline")
        with closing(sqlite3.connect(path)) as c:
            c.executescript("""
            INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled) VALUES (1,'qa-host','qa-host','QA',0);
            INSERT INTO LiveSessions(Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt) VALUES
             (1,1,'r','2025-01-01','2025-01-01 01:00:00'),(2,1,'r2','2025-01-01',NULL),(3,1,'r3','2024-01-01','2024-01-02');
            INSERT INTO IntegrationClients(Id,LiveChannelId,Name,Scopes,KeyHash,Enabled,CreatedAt,ExpiresAt)
              VALUES ('qa',1,'QA','','',0,'2025-01-01','2025-01-01');
            """)
            insert="""INSERT INTO LiveInteractions(LiveSessionId,ClientId,SourceEventId,ExternalUserId,Username,DisplayName,
                Kind,Content,OccurredAt,ReceivedAt,ContactId,LeadId,State,Attempts,NextAttemptAt,ErrorCode,Reason,
                CreatedContact,CreatedLead,Answered) VALUES (?,'qa',?,'qa','qa','QA','Comment',?,'2025-01-01 00:05:00',
                '2025-01-01 00:05:00',?,?,?,0,'2099-01-01','','',0,0,0)"""
            for i,msg in enumerate(["Đổi bằng giá bao nhiêu; 0900009999","Mất bằng A1, ở Hà Nội","Đổi bằng sai","Đừng nhắn tin nữa","Em muốn học B","Hỏi giúp bạn về đổi bằng"]):
                c.execute(insert,(1,f's{i}',msg,leads[i]['contactId'],leads[i]['id'],'Pending' if i==2 else 'Processed'))
            for j in (2,3):c.execute(insert,(j,f'session{j}','Không xử lý',leads[0]['contactId'],leads[0]['id'],'Processed'))
            c.commit()
        with patch.dict(os.environ,{"PostLiveAI__Enabled":"true"}):
            with qa.server(root):
                assert Fake.calls==0 and not query("SELECT * FROM PostLiveAssessmentV1")
                with closing(sqlite3.connect(path)) as c:c.execute("UPDATE LiveInteractions SET State='Processed' WHERE State='Pending'");c.commit()
                r=wait(6)
                assert [x[1:] for x in r]==[('PROPOSED',''),('REVIEW','VERIFY_SERVICE'),('REVIEW','INVALID_EVIDENCE'),('REVIEW','CONTACT_REVIEW'),('REVIEW','VERIFY_SERVICE'),('REVIEW','UNCLEAR_NEED')],r
                assert not query("SELECT * FROM LeadIntelligenceScoreV1") and Fake.calls==6
            with qa.server(root):
                time.sleep(1);assert Fake.calls==6
                with closing(sqlite3.connect(path)) as c:
                    c.execute(insert,(1,'late','Đổi bằng bổ sung',leads[0]['contactId'],leads[0]['id'],'Processed'));c.commit()
                for _ in range(180):
                    if any('bổ sung' in f['quote'] for f in json.loads(query("SELECT ResultJson FROM PostLiveAssessmentV1 ORDER BY LeadId")[0][0])['facts']):break
                    time.sleep(.1)
                else:raise AssertionError("late comment not included")
                assert Fake.calls==7
            with patch.dict(os.environ,{"PostLiveAI__Apply":"true"}),qa.server(root):
                for _ in range(180):
                    if query("SELECT Id FROM LeadIntelligenceScoreV1"):break
                    time.sleep(.1)
                assert len(query("SELECT Id FROM LeadIntelligenceScoreV1"))==1
                assert query("SELECT Status FROM PostLiveAssessmentV1 ORDER BY LeadId")[0][0]=="APPLIED"
            # A subsequent scoring run must not overwrite anyone's prior official score.
            before=query("SELECT Id,Payload FROM LeadIntelligenceScoreV1")
            with closing(sqlite3.connect(path)) as c:
                c.execute(insert,(1,'late-2','Đổi bằng giá mới',leads[0]['contactId'],leads[0]['id'],'Processed'));c.commit()
            with patch.dict(os.environ,{"PostLiveAI__Apply":"true"}),qa.server(root):
                for _ in range(160):
                    if query("SELECT Reason FROM PostLiveAssessmentV1 ORDER BY LeadId")[0][0]=="EXISTING_SCORE_PRESERVED":break
                    time.sleep(.1)
                else:raise AssertionError("prior-score safeguard missing")
                assert query("SELECT Id,Payload FROM LeadIntelligenceScoreV1")==before
            used=query("SELECT Calls FROM PostLiveAIBudgetV1")[0][0]
            assert used==Fake.calls
            with patch.dict(os.environ,{"PostLiveAI__Model":"new-local-model","PostLiveAI__MaxCallsPerDay":str(used)}),qa.server(root):
                time.sleep(.6);assert used==Fake.calls
            with closing(sqlite3.connect(path)) as c:
                c.execute("UPDATE LiveInteractions SET Username='QA-HOST' WHERE SourceEventId='s4'");c.commit()
            with patch.dict(os.environ,{"PostLiveAI__MaxCallsPerDay":str(used)}),qa.server(root):
                for _ in range(150):
                    if query(f"SELECT Reason FROM PostLiveAssessmentV1 WHERE LeadId={leads[4]['id']}")==[("VERIFY_SPEAKER",)]:break
                    time.sleep(.1)
                else:raise AssertionError("host speech was not held")
                assert Fake.calls==used
    print("PASS: host exclusion/budget/official score preservation, pending/open/boundary, 6 leads, redaction, service mismatch, invalid citation, preview, restart, late comment, apply")
if __name__=="__main__":
    s=ThreadingHTTPServer(("127.0.0.1",0),Fake);threading.Thread(target=s.serve_forever,daemon=True).start()
    try:
        with tempfile.TemporaryDirectory() as d:test(Path(d),s.server_port)
    finally:s.shutdown();s.server_close()
