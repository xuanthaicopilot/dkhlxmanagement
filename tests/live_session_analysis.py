"""Full closed LIVE session on a disposable Release host and synthetic SQLite data."""
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
import windows_acceptance as qa

URL = "/live/sessions/1/analysis"


def fixture(db, leads):
    db.executescript("""
        INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled)
        VALUES (1,'qa-session','qa_session','Kênh giả',0);
        INSERT INTO LiveSessions(Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt)
        VALUES (1,1,'qa-ended','2025-01-01 00:00:00','2025-01-01 01:00:00'),
            (2,1,'qa-open','2025-01-01 00:00:00',NULL);
        INSERT INTO IntegrationClients(Id,LiveChannelId,Name,Scopes,KeyHash,Enabled,CreatedAt,ExpiresAt)
        VALUES ('qa',1,'QA','','',0,'2025-01-01','2025-01-01');
    """)
    sql = """
        INSERT INTO LiveInteractions(LiveSessionId,ClientId,SourceEventId,ExternalUserId,Username,DisplayName,
            Kind,Content,OccurredAt,ReceivedAt,ContactId,LeadId,State,Attempts,NextAttemptAt,ErrorCode,Reason,
            CreatedContact,CreatedLead,Answered)
        VALUES (?,'qa',?,'qa-user','qa-user','QA','Comment',?,'2025-01-01 00:05:00','2025-01-01 00:05:00',
            ?,?,?,0,'2099-01-01','','',0,0,0)
    """
    for i, lead in enumerate(leads[:98]):
        msg = {1: "Đừng nhắn tin nữa", 2: "Mất bằng A1, ở Hà Nội", 3: "Xin chào cả nhà", 4: "Học bằng A1 giá bao nhiêu",
               5: "Em không muốn đăng ký, hỏi giúp bạn", 7: "Học bằng A1 giá bao nhiêu"}.get(i, "Cấp đổi bằng giá bao nhiêu")
        args = (1, f"qa-{i}", msg, lead["contactId"], lead["id"], "Pending" if i == 7 else "Processed")
        db.execute(sql, args)
    first = leads[0]
    db.execute(sql, (1, "second-comment-same-lead", "Cấp đổi cần giấy tờ gì", first["contactId"], first["id"], "Processed"))
    extra = leads[-1]
    db.execute(sql, (1, "unlinked", "Xin chào", None, None, "Processed"))
    db.execute(sql, (2, "other-session", "Xin chào", extra["contactId"], extra["id"], "Processed"))
    db.commit()


def run(root):
    settings = dict(LIVE_REPLAY_IMPORT_ENABLED="true", LEAD_SCORING_ENABLED="true", AI_TAGGING_ENABLED="false",
                    TRANSCRIPTION_ENABLED="false", CUSTOMER_CARE_AUTOMATION_ENABLED="false")
    with patch.dict(os.environ, settings):
        a = qa.api.Client()
        with qa.server(root) as env:
            a.login("admin")
            a.get(URL, expected=503)
            leads = [a.post("/leads", dict(name=f"Khách giả {i}", phone=f"090000{i:04d}",
                       service="A1" if i in {2, 4, 7} else "Cấp đổi GPLX", source="Website"))
                     for i in range(99)]
            a.post("/admin/users", dict(username="qa_analysis", displayName="QA", role="Advisor", password=qa.api.PASS))
        with closing(sqlite3.connect(root / "data" / "dkhlx.db")) as db:
            fixture(db, leads)
            db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
        qa.backup_command(env, "migrate-live-replay", root / "before.db", "--confirm-offline")
        with qa.server(root), sync_playwright() as pw:
            a = qa.api.Client()
            a.login("admin")
            advisor = qa.api.Client()
            advisor.login("qa_analysis")
            advisor.get(URL, expected=403)
            a.get("/live/sessions/2/analysis", expected=409)
            a.get("/live/sessions/999/analysis", expected=404)
            a.get(URL + "?after=1", expected=400)
            first_page = a.get(URL)
            assert first_page["total"] == 98 and first_page["unlinkedComments"] == 1
            batch, merged, pages = first_page, [], 0
            while True:
                assert len(batch["rows"]) <= 20 and batch["total"] == 98
                merged.extend(batch["rows"])
                pages += 1
                if batch["next"] is None:
                    break
                batch = a.get(URL + f"?snapshot={batch['snapshot']}&after={batch['next']}")
            assert pages == 5 and {r["leadId"] for r in merged} == {l["id"] for l in leads[:98]}
            by_id = {r["leadId"]: r for r in merged}
            def row(i): return by_id[leads[i]["id"]]
            assert row(0)["status"] == "ANALYZED" and row(0)["proposedScore"] is not None
            assert "PRICE_QUESTION" in row(0)["tags"] and "DOCUMENT_QUESTION" in row(0)["tags"]
            assert row(1)["reason"] == "CONTACT_REVIEW" and row(1)["proposedScore"] is None
            assert row(2)["reason"] == "VERIFY_SERVICE" and row(2)["proposedScore"] is None
            assert row(3)["reason"] == "NO_CLEAR_SIGNAL"
            assert row(4)["reason"] == "LOCATION_UNKNOWN"
            assert row(5)["proposedScore"] is None
            assert row(7)["reason"] == "NO_PROCESSED_COMMENT"
            assert not any("phone" in r or "name" in r or "text" in r for r in merged)

            binary = os.environ.get("DKHLX_CHROMIUM")
            with pw.chromium.launch(executable_path=binary) as browser:
                page = browser.new_page(viewport={"width": 390, "height": 844})
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.goto(qa.api.BASE + "/Login")
                page.get_by_label("Tên đăng nhập").fill("admin")
                page.get_by_label("Mật khẩu").fill(qa.api.PASS)
                page.get_by_role("button", name="Đăng nhập", exact=True).click()
                page.goto(qa.api.BASE + "/#/live/1")
                interrupted = False
                def timeout_once(route):
                    nonlocal interrupted
                    if not interrupted and "after=" in route.request.url:
                        interrupted = True
                        route.fulfill(status=503, body="fixture timeout")
                    else:
                        route.continue_()
                page.route("**/analysis*", timeout_once)
                page.get_by_role("button", name="Phân tích toàn bộ phiên", exact=True).click()
                expect(page.get_by_text("20 / 98", exact=True)).to_be_visible()
                page.get_by_role("button", name="Tiếp tục từ lô lỗi").click()
                expect(page.get_by_text("98 / 98", exact=True)).to_be_visible(timeout=12000)
                expect(page.get_by_text("Đã xử lý hết lead trong lượt này.")).to_be_visible()
                page.get_by_role("button", name="Cần xử lý", exact=True).click()
                expect(page.get_by_text("Chưa thấy nhu cầu rõ", exact=True).first).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                assert not errors, errors
                page.goto(qa.api.BASE + "/#/live/2")
                expect(page.get_by_role("heading", name="Phiên qa-open")).to_be_visible()
                expect(page.get_by_role("button", name="Phân tích toàn bộ phiên", exact=True)).to_have_count(0)

        with closing(sqlite3.connect(root / "data" / "dkhlx.db")) as db:
            for table in ["LeadIntelligenceScoreV1", "LeadMuseBatchV1", "LeadMuseResultV1", "Messages"]:
                assert db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0, table
        with patch.dict(os.environ, {"LEAD_SCORING_ENABLED": "false"}), qa.server(root):
            a = qa.api.Client()
            a.login("admin")
            a.get(URL, expected=404)
    print("PASS: 98/98 unique leads in 5 pages; negatives, synthetic mobile UI retry, no score/Muse/message writes.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="qa-live-session-") as folder:
        run(Path(folder))
