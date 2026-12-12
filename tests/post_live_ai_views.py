"""Real Release host, isolated SQLite. Views get results without starting inference."""
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from unittest.mock import patch
from contextlib import closing
from playwright.sync_api import sync_playwright, expect
import windows_acceptance as qa

def run(root):
    # Empty local model intentionally keeps the worker inert; the worker is covered
    # by its own end-to-end synthetic Ollama tests.
    settings = dict(
        PostLiveAI__Enabled="true",PostLiveAI__StartUtc="2024-01-01T00:00:00Z",
        PostLiveAI__Model="",LEAD_SCORING_ENABLED="true",LIVE_REPLAY_IMPORT_ENABLED="true",
    )
    with patch.dict(os.environ,settings):
        with qa.server(root) as env:
            a=qa.api.Client(); a.login("admin")
            a.post("/admin/users",{"username":"qa_ai_assigned","displayName":"Advisor 1","role":"Advisor","password":qa.api.PASS})
            a.post("/admin/users",{"username":"qa_ai_unassigned","displayName":"Advisor 2","role":"Advisor","password":qa.api.PASS})
            owner=qa.api.Client().login("qa_ai_assigned")["id"]
            lead=a.post("/leads",{"name":"Lead UI tổng hợp","phone":"0900000351","service":"Cấp đổi GPLX","source":"QA","ownerId":owner})
        with closing(sqlite3.connect(root/"data/dkhlx.db")) as db:
            db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
        qa.backup_command(env,"migrate-live-replay",root/"before.db","--confirm-offline")
        with closing(sqlite3.connect(root/"data/dkhlx.db")) as db:
            db.executescript("""
                INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled)
                VALUES(951,'qa-ai-ui','qa_ai_ui','Kênh tổng hợp',0);
                INSERT INTO LiveSessions(Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt)
                VALUES(951,951,'ui-post-live','2025-01-02 00:00:00','2025-01-02 01:00:00'),
                      (952,951,'ui-open-live','2025-01-02 00:00:00',NULL);
                INSERT INTO IntegrationClients(Id,LiveChannelId,Name,Scopes,KeyHash,Enabled,CreatedAt,ExpiresAt)
                VALUES('ai-ui',951,'QA','','',0,'2025-01-01','2025-01-01');
            """)
            evidence="Em muốn hỏi cấp đổi GPLX"
            db.execute("""INSERT INTO LiveInteractions(Id,LiveSessionId,ClientId,SourceEventId,ExternalUserId,
                Username,DisplayName,Kind,Content,OccurredAt,ReceivedAt,ContactId,LeadId,State,Attempts,NextAttemptAt,
                ErrorCode,Reason,CreatedContact,CreatedLead,Answered)
                VALUES(951,951,'ai-ui','ai-ui-event','qa','qa','QA','Comment',?,'2025-01-02 00:05:00',
                '2025-01-02 00:05:00',?,?,'Processed',0,'2099-01-01','','',0,0,0)
            """,(evidence,lead["contactId"],lead["id"]))
            result={"facts":[{"field":"service","value":"exchange","commentId":951,"quote":evidence}],"neverExpose":"private-marker"}
            db.execute("""INSERT INTO PostLiveAssessmentV1
                (SessionId,LeadId,Fingerprint,Status,Reason,ResultJson,ScoreJson,UpdatedAtUtc)
                VALUES(951,?,'ui-demo','PROPOSED','',?,?, '2025-01-02T01:10:00Z')
            """,(lead["id"],json.dumps(result),json.dumps({"total":60,"grade":"WARM","model":"fixture"})))
            db.commit()
        with qa.server(root), sync_playwright() as pw:
            a=qa.api.Client();a.login("admin")
            assigned=qa.api.Client();assigned.login("qa_ai_assigned")
            other=qa.api.Client();other.login("qa_ai_unassigned")
            session="/live/sessions/951/post-live-ai"
            lead_view=f"/leads/{lead['id']}/post-live-ai"
            qa.api.Client().get(session,expected=401)
            assigned.get(session,expected=403)
            other.get(lead_view,expected=404)
            rows=assigned.get(lead_view)["rows"]
            assert rows[0]["facts"][0]["quote"]==evidence and rows[0]["score"]==60
            assert "private-marker" not in str(rows)
            assert a.get(session)["counts"]==[{"status":"PROPOSED","count":1}]
            assert a.get("/live/sessions/952/post-live-ai")["state"]=="live_not_ended"
            with pw.chromium.launch(executable_path=os.environ.get("DKHLX_CHROMIUM")) as browser:
                page=browser.new_page(viewport={"width":390,"height":844})
                errors=[]
                page.on("pageerror",lambda error:errors.append(str(error)))
                page.goto(qa.api.BASE+"/Login")
                page.get_by_label("Tên đăng nhập").fill("admin")
                page.get_by_label("Mật khẩu").fill(qa.api.PASS)
                page.get_by_role("button",name="Đăng nhập",exact=True).click()
                page.wait_for_url(qa.api.BASE+"/")
                page.goto(qa.api.BASE+"/#/live/951")
                expect(page.get_by_role("heading",name="AI phân tích sau LIVE",exact=True)).to_be_visible()
                expect(page.get_by_text("60 dự kiến",exact=True)).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                page.get_by_role("button",name=f"Lead #{lead['id']}",exact=True).click()
                expect(page.get_by_role("heading",name="Điểm và dẫn chứng Lead",exact=True)).to_be_visible()
                expect(page.get_by_text("60 dự kiến",exact=True)).to_be_visible()
                expect(page.get_by_text("private-marker",exact=True)).to_have_count(0)
                assert not errors,errors
            with closing(sqlite3.connect(root/"data/dkhlx.db")) as db:
                db.execute("UPDATE LiveInteractions SET LeadId=NULL WHERE Id=951")
                db.commit()
            row=assigned.get(lead_view)["rows"][0]
            assert row["reason"]=="STALE_EVIDENCE" and row["score"] is None and not row["facts"]
    qa.api.check("session and Lead 360 UI with durable result, advisor scope and no provider raw fields")

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-ai-view-") as folder:
        run(Path(folder))
