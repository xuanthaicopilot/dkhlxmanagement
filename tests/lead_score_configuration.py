"""Versioned score administration, upgrade path, and browser-to-SQLite integration."""
import json
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
import windows_acceptance as qa

CONFIG = "/lead-intelligence/configuration"
BULK = "/live/sessions/1/analysis"


def run(root):
    with patch.dict(os.environ, dict(LEAD_SCORING_ENABLED="true", LIVE_REPLAY_IMPORT_ENABLED="true",
                                    CUSTOMER_CARE_AUTOMATION_ENABLED="false", AI_TAGGING_ENABLED="false")):
        a = qa.api.Client()
        with qa.server(root) as env:
            a.login("admin")
            lead = a.post("/leads", dict(name="Lead thử lưu phiên bản", phone="0900000014", service="Cấp đổi GPLX", source="Website"))
            a.post("/admin/users", dict(username="qa_advisor", displayName="QA", role="Advisor", password=qa.api.PASS))
        dbfile = root / "data" / "dkhlx.db"
        with closing(sqlite3.connect(dbfile)) as db:
            db.executescript("""
                INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled)
                    VALUES (1,'qa-score','qa-score','QA',0);
                INSERT INTO LiveSessions(Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt)
                    VALUES (1,1,'qa-score','2025-01-01 00:00:00','2025-01-01 01:00:00');
                INSERT INTO IntegrationClients(Id,LiveChannelId,Name,Scopes,KeyHash,Enabled,CreatedAt,ExpiresAt)
                    VALUES ('qa',1,'QA','','',0,'2025-01-01','2025-01-01');
            """)
            db.execute("""
                INSERT INTO LiveInteractions(Id,LiveSessionId,ClientId,SourceEventId,ExternalUserId,Username,DisplayName,
                    Kind,Content,OccurredAt,ReceivedAt,ContactId,LeadId,State,Attempts,NextAttemptAt,ErrorCode,Reason,
                    CreatedContact,CreatedLead,Answered)
                VALUES (1,1,'qa','qa-comment','qa-user','qa_user','QA','Comment','Cấp đổi bằng giá bao nhiêu',
                    '2025-01-01 00:05:00','2025-01-01 00:05:00',?,?,'Processed',0,'2099-01-01','','',0,0,0)
                """, (lead["contactId"], lead["id"]))
            db.commit()
            db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
        qa.backup_command(env, "migrate-live-replay", root / "initial.db", "--confirm-offline")
        with closing(sqlite3.connect(dbfile)) as db:
            # Reproduce the already-migrated previous release, which had no configuration table.
            db.execute("DROP TABLE LeadScoreConfigurationV1")
            db.commit()
        score_path = f"/leads/{lead['id']}/intelligence"
        sample = dict(evidenceId=1, intent=2, readiness=0, daysUntilService=None, preferredArea=None, travelConfirmed=False, phoneVerified=False)
        with qa.server(root):
            a = qa.api.Client()
            a.login("admin")
            cfg = a.get(CONFIG)
            assert not cfg["ready"] and cfg["active"]["version"] == "dkhlx-score-v1"
            a.post(CONFIG, dict(expectedVersion=cfg["active"]["version"], weights=cfg["active"]["weights"],
                              thresholds=cfg["active"]["thresholds"], reason="Chuẩn bị cấu hình"), expected=503)
            before = a.post(score_path+"/score", sample)
            assert a.get(BULK)["rows"][0]["proposedScore"] == before["total"]
        with closing(sqlite3.connect(dbfile)) as db:
            db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
            previous = db.execute("SELECT Payload FROM LeadIntelligenceScoreV1 ORDER BY Id").fetchall()
        qa.backup_command(env, "migrate-live-replay", root / "before-config.db", "--confirm-offline")
        with qa.server(root), sync_playwright() as pw:
            a = qa.api.Client(); a.login("admin")
            advisor = qa.api.Client(); advisor.login("qa_advisor")
            advisor.get(CONFIG, expected=403)
            advisor.post(CONFIG+"/preview", {}, expected=403)
            cfg = a.get(CONFIG)
            assert cfg["ready"] and not cfg["history"]
            proposal = dict(expectedVersion=cfg["active"]["version"],
                weights=dict(intent=0, fit=65, readiness=10, contact=20, recency=5),
                thresholds=dict(hot=90, warm=55, potential=35, cold=15), reason="Thử thay đổi theo phiên bản")
            a.post(CONFIG, proposal, csrf=False, expected=400)
            a.post(CONFIG+"/preview", {**proposal, "weights": {**proposal["weights"], "fit": 64}}, expected=400)
            a.post(CONFIG+"/preview", {**proposal, "thresholds": {**proposal["thresholds"], "hot": 50}}, expected=400)
            checked = a.post(CONFIG+"/preview", proposal)
            assert checked["examples"][0]["current"] == before["total"] and checked["examples"][0]["proposedGrade"] == "WARM"
            assert not a.get(CONFIG)["history"]
            assert a.get(BULK)["model"] == cfg["active"]["version"]

            with pw.chromium.launch(executable_path=os.environ.get("DKHLX_CHROMIUM")) as browser:
                page = browser.new_page(viewport={"width": 390, "height": 844})
                errors = []; page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.goto(qa.api.BASE + "/Login")
                page.get_by_label("Tên đăng nhập").fill("admin")
                page.get_by_label("Mật khẩu").fill(qa.api.PASS)
                page.get_by_role("button", name="Đăng nhập", exact=True).click()
                page.goto(qa.api.BASE + "/#/leads")
                page.get_by_role("button", name="Lead Intelligence", exact=True).click()
                page.get_by_role("button", name="Cấu hình điểm", exact=True).click()
                expect(page.get_by_role("heading", name="Cấu hình điểm Lead", exact=True)).to_be_visible()
                page.get_by_role("button", name="Sửa cấu hình", exact=True).click()
                dialog = page.get_by_role("dialog")
                dialog.get_by_label("Trọng số: Ý định", exact=True).fill("0")
                dialog.get_by_label("Trọng số: Khả năng phục vụ", exact=True).fill("65")
                dialog.get_by_label("Trọng số: Mức sẵn sàng", exact=True).fill("10")
                dialog.get_by_label("Trọng số: Khả năng liên hệ", exact=True).fill("20")
                dialog.get_by_label("Ngưỡng: Nóng (HOT)", exact=True).fill("90")
                dialog.get_by_label("Ngưỡng: Ấm (WARM)", exact=True).fill("55")
                dialog.get_by_label("Ngưỡng: Tiềm năng (POTENTIAL)", exact=True).fill("35")
                dialog.get_by_label("Ngưỡng: Lạnh (COLD)", exact=True).fill("15")
                dialog.get_by_label("Lý do thay đổi", exact=True).fill(proposal["reason"])
                dialog.get_by_role("button", name="Xem trước thay đổi", exact=True).click()
                expect(dialog.get_by_role("heading", name="Xem trước cấu hình điểm", exact=True)).to_be_visible()
                expect(dialog.get_by_text(f"#{lead['id']}", exact=True)).to_be_visible()
                dialog.get_by_role("button", name="Áp dụng cấu hình", exact=True).click()
                expect(dialog).not_to_be_visible()
                expect(page.get_by_text(proposal["reason"], exact=True)).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                assert not errors, errors

            active = a.get(CONFIG)["active"]
            assert active["version"].startswith("dkhlx-ui-") and active["weights"] == proposal["weights"]
            a.post(CONFIG, proposal, expected=409)
            a.post("/lead-intelligence/recalculate", dict(leadIds=[lead["id"]], preview=False,
                expectedModel=proposal["expectedVersion"]), expected=409)
            a.get(BULK+f"?snapshot=1&after=0&model={proposal['expectedVersion']}", expected=409)
            bulk = a.get(BULK)
            assert bulk["model"] == active["version"] and bulk["rows"][0]["proposedScore"] == checked["examples"][0]["proposed"]
            assert a.post(score_path+"/score?preview=true", sample)["grade"] == "WARM"
            with closing(sqlite3.connect(dbfile)) as db:
                assert db.execute("SELECT Payload FROM LeadIntelligenceScoreV1 ORDER BY Id").fetchall() == previous
                assert db.execute("SELECT COUNT(*) FROM AuditLogs WHERE Action='ActivateLeadScoreConfiguration'").fetchone()[0] == 1
            res = a.post("/lead-intelligence/recalculate", dict(leadIds=[lead["id"]], preview=False, expectedModel=active["version"]))
            assert res["results"][0]["grade"] == "WARM"
        with closing(sqlite3.connect(dbfile)) as db:
            db.execute("UPDATE LiveInteractions SET OccurredAt=datetime('now','-1 minute') WHERE Id=1")
            db.commit()
        with qa.server(root):
            a = qa.api.Client(); a.login("admin")
            assert a.get(CONFIG)["active"]["version"] == active["version"]
            # Force a recency change; score >80 stays WARM with custom HOT threshold 90.
            a.post("/lead-intelligence/refresh-recency")
        with closing(sqlite3.connect(dbfile)) as db:
            history = db.execute("SELECT Payload FROM LeadIntelligenceScoreV1 ORDER BY Id").fetchall()
            assert history[0] == previous[0]
            latest = json.loads(history[-1][0])
            assert latest["model"] == active["version"] and latest["thresholds"]["hot"] == 90
            assert latest["grade"] == "WARM" and latest["recency"] == 5 and len(history) >= 3
            assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    print("PASS: prior SQLite data, config fallback/migration, admin/CSRF/stale/validation, mobile preview/apply, versioned scoring and LIVE.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="qa-score-config-") as folder:
        run(Path(folder))
