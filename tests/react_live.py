"""Opt-in G4 routes. Disposable local API + Sandbox data; never starts a provider."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlsplit
import os
import sqlite3
from contextlib import closing
import time
from playwright.sync_api import expect, sync_playwright
from react_leads import sign_in
import windows_acceptance as qa

api = qa.api


def seed():
    a = api.Client()
    a.login("admin")
    a.post("/admin/users", dict(username="qa_other", displayName="QA other", role="Advisor", password=api.PASS))
    cid = a.post("/live/channels", dict(channelExternalId="qa-react", username="qa_react", displayName="Kênh QA"))["id"]
    a.put(f"/live/channels/{cid}", dict(enabled=True))
    token = a.post("/integrations/clients", dict(channelId=cid, name="QA", scopes=["live.events.write"], days=1))["token"]
    anon = api.Client()
    def intake(path, body):
        headers = {"Authorization": "Bearer "+token, "X-Request-Time": str(int(time.time()))}
        return anon.post("/intake/live/"+path, body, headers=headers)
    now = datetime.now(timezone.utc) - timedelta(seconds=5)
    start = (now-timedelta(minutes=20)).isoformat()
    ended = intake("sessions", dict(externalRoomId="qa-ended", startedAt=start))["id"]
    events = [dict(sourceEventId=f"evt-{i}", externalUserId=f"person-{i}", username=f"qa_{i}",
                   displayName=f"Khách QA {i:02}", kind="Comment", content="Học bằng A1 giá bao nhiêu?",
                   occurredAt=now.isoformat(), origin="QA") for i in range(23)]
    intake("interactions/batch", dict(sessionId=ended, events=events))
    for _ in range(150):
        if not a.get(f"/live/sessions/{ended}")["pending"]:
            break
        time.sleep(.2)
    intake(f"sessions/{ended}/end", dict(endedAt=now.isoformat()))
    opened = intake("sessions", dict(externalRoomId="qa-open", startedAt=now.isoformat()))["id"]
    leads = a.get(f"/live/sessions/{ended}/leads")
    assert len(leads) == len(events)
    lid = leads[0]["id"]
    a.post(f"/leads/{lid}/permission", dict(channel="TikTok", purpose="Consultation", state="Granted", evidence="QA only"))
    thread = a.post("/conversations", dict(leadId=lid, provider="TikTok", channelId=cid,
                    externalId="qa-thread", evidence="QA verified"))["id"]
    return a, ended, opened, thread


def run(root):
    with qa.server(root) as env:
        pass
    with closing(sqlite3.connect(root / "data" / "dkhlx.db")) as db:
        db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchall()
    # Existing test-host setup command on this fresh ephemeral test store only.
    qa.backup_command(env, "migrate-live-replay", root/"before.db", "--confirm-offline")
    with qa.server(root), sync_playwright() as pw:
        a, ended, opened, thread = seed()
        browser = pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        p = browser.new_page(viewport={"width":1440,"height":960}, locale="vi-VN")
        p.set_default_timeout(7000)
        errors, writes, paths = [], [], []
        p.on("pageerror",lambda error:errors.append(str(error)))
        p.on("console",lambda m:errors.append(m.text[:100]) if "Security Policy" in m.text else None)
        def observe(req):
            path = urlsplit(req.url).path
            paths.append(path)
            if req.method not in ["GET", "HEAD"] and path.startswith("/api/"):
                writes.append((path, bool(req.headers.get("x-csrf-token"))))
        p.on("request", observe)
        ui = p.locator(".lc")
        def button(name):
            return ui.get_by_role("button", name=name, exact=True)
        def go(route):
            p.goto(api.BASE+"/?ui=react#/"+route)
            expect(ui).to_be_visible()
        def snapshot(name):
            if os.getenv("DKHLX_G4_SHOTS"):
                dest=Path(os.environ["DKHLX_G4_SHOTS"])
                dest.mkdir(exist_ok=True)
                p.screenshot(path=dest/(name+".png"), full_page=False)
        def mobile():
            p.set_viewport_size({"width":390,"height":844})
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        def confirm(name="Xác nhận"):
            p.get_by_role("dialog").get_by_role("button", name=name, exact=True).click()
            expect(p.get_by_role("dialog")).to_have_count(0)
        try:
            sign_in(p, "admin", "/?ui=react#/live")
            expect(button("qa-ended")).to_be_visible()
            expect(button("qa-open")).to_be_visible()
            expect(ui).to_contain_text("Chưa ghi nhận kết thúc")
            button("qa-open").click()
            expect(ui).to_contain_text("Phiên qa-open")
            expect(button("Xem trước theo quy tắc")).to_have_count(0)
            p.go_back()
            button("qa-ended").click()
            expect(ui).to_contain_text("Phiên qa-ended")
            expect(ui.locator("tbody tr")).to_have_count(23)
            assert p.url.endswith("#/live/"+str(ended))
            assert not any(path.endswith("/analysis") for path in paths)
            snapshot("g4-room")
            api.check("Open and closed rooms distinct; Back; 23 comments; no auto analysis")
            button("Dữ liệu hậu kỳ").click()
            expect(ui).to_contain_text("Lead duy nhất")
            assert a.get(f"/live/sessions/{ended}/intelligence-report")["uniqueLeads"] == 23
            button("Xem trước theo quy tắc").click()
            expect(ui).to_contain_text("Đã hoàn thành · 23 / 23")
            assert paths.count(f"/api/live/sessions/{ended}/analysis") == 2
            expect(ui.locator("tbody tr")).to_have_count(23)
            mobile()
            snapshot("g4-preview-mobile")
            api.check("Read-only report and 2-page full-session preview; 23 unique Leads, 390px")
            go("live-performance")
            expect(ui).to_contain_text("Chưa đo được")
            expect(ui).to_contain_text("1/2 phiên đủ điều kiện")
            p.get_by_label("Gom theo").select_option("week")
            button("Áp dụng").click()
            expect(ui).to_contain_text("Danh sách phiên LIVE · 2")
            for session in [ended, opened]:
                p.get_by_label("So sánh phiên "+str(session)).check()
            expect(ui).to_contain_text("2/4 phiên")
            mobile()
            button("365 ngày").click()
            expect(p.get_by_label("Gom theo")).to_have_value("month")
            expect(ui).to_contain_text("0/4 phiên")
            snapshot("g4-dashboard-mobile")
            api.check("Day/week/month, compare, excluded open session, null viewer denominator")
            go("conversion")
            expect(ui).to_contain_text("Khách duy nhất")
            p.get_by_label("Mã phiên").fill(str(ended))
            button("Áp dụng").click()
            expect(ui.locator("dl dd").nth(1)).to_have_text("23")
            mobile()
            assert not writes, writes
            api.check("Analytics matches session; no mutations while viewing or filtering")
            go("inbox")
            ui.locator("tbody button").first.click()
            button("Soạn nháp").click()
            p.get_by_label("Nội dung",exact=True).fill("Nháp QA")
            confirm("Lưu nháp")
            expect(ui).to_contain_text("Nháp QA")
            button("Duyệt").click()
            confirm()
            expect(ui).to_contain_text("Đã duyệt, chưa gửi")
            button("Nhân viên tiếp quản").click()
            confirm()
            expect(ui).to_contain_text("Nhân viên đang tiếp quản")
            check = a.get(f"/conversations/{thread}/messages")
            assert check["paused"] and len(check["rows"]) == 1 and check["rows"][0]["state"]=="Approved"
            mobile()
            snapshot("g4-inbox-mobile")
            api.check("Verified thread; draft/approve/takeover persisted, no send")
            go("automation")
            button("Tạo quy tắc").click()
            p.get_by_label("Tên công việc").fill("QA Disabled")
            confirm("Lưu quy tắc")
            button("QA Disabled").click()
            p.get_by_label("Tên công việc").fill("QA renamed")
            confirm("Lưu quy tắc")
            expect(button("QA renamed")).to_be_visible()
            assert not any(x["enabled"] for x in a.get("/automations")["rules"] if x["name"]=="QA renamed")
            api.check("Automation create and revision edit stay disabled")
            go("live")
            button("Thêm kênh").click()
            p.get_by_label("ID kênh ổn định").fill("qa-new")
            p.get_by_label("Username",exact=True).fill("qa_new")
            p.get_by_label("Tên hiển thị").fill("Bản thử")
            confirm("Lưu")
            row=ui.locator("tr").filter(has_text="Bản thử")
            row.get_by_role("button",name="Sửa kênh").click()
            p.get_by_label("Tên hiển thị").fill("QA mới")
            confirm("Lưu")
            ui.locator("tr").filter(has_text="QA mới").get_by_role("button",name="Xóa kết nối").click()
            confirm()
            expect(ui).not_to_contain_text("QA mới")
            assert len(a.get("/live/channels"))==1
            assert all(ok for _,ok in writes)
            assert not any("/send" in path or "/connect" in path or "/euler" in path for path,_ in writes)
            api.check("Scoped channel create/edit/archive; every mutation has CSRF; no connect, Euler or send")
            go("live/"+str(ended))
            button("Đánh dấu đã trả lời").first.click()
            confirm()
            expect(ui.get_by_text("Đã trả lời",exact=True)).to_have_count(1)
            expect(button("Về giao diện cũ")).to_have_count(0)
            p.goto(p.url.replace("?ui=react", "?ui=razor", 1))
            expect(ui).to_have_count(0)
            expect(p.get_by_role("heading",name="Phiên qa-ended",exact=True)).to_be_visible()
            api.check("Answered marker saved; same session Razor fallback")
            # Verify the actual G2 toolbar/guard integration when present in the build.
            if os.getenv("DKHLX_TEST_G2") == "1":
                p.goto(api.BASE+"/?ui=react#/leads")
                p.get_by_role("button",name="Lead Intelligence",exact=True).click()
                button("Cấu hình điểm").click()
                button("Sửa cấu hình").click()
                p.get_by_label("Ý định",exact=True).fill("34")
                p.get_by_label("Khả năng phục vụ",exact=True).fill("26")
                p.get_by_label("Lý do thay đổi",exact=True).fill("QA thang điểm")
                confirm("Xem trước thay đổi")
                expect(ui).to_contain_text("Chưa lưu")
                current = a.get("/lead-intelligence/configuration")["active"]
                assert current["weights"]["intent"]==35
                button("Áp dụng cấu hình").click()
                confirm()
                expect(ui).to_contain_text("dkhlx-ui-")
                policy = a.get("/lead-intelligence/configuration")["active"]
                assert policy["weights"]["intent"]==34 and policy["weights"]["fit"]==26
                snapshot("g4-score-mobile")
                api.check("Lead Intelligence via G2; preview does not apply; explicit versioned configuration")
                lid = a.get(f"/conversations/{thread}/messages")["leadId"]
                p.goto(api.BASE+f"/?ui=react#/leads/{lid}")
                p.get_by_role("button",name="Lịch sử & chăm sóc",exact=True).click()
                p.get_by_role("button",name="Điểm và dẫn chứng",exact=True).click()
                button("Chấm điểm").click()
                p.get_by_role("combobox",name="Ý định",exact=True).select_option("2")
                p.get_by_label("Khu vực mong muốn").fill("TP.HCM")
                confirm("Xem trước")
                expect(ui).to_contain_text("Điểm dự kiến")
                assert not a.get(f"/leads/{lid}/intelligence")["history"]
                button("Lưu điểm").click()
                confirm()
                expect(ui.locator("tbody tr").first).to_be_visible()
                assert a.get(f"/leads/{lid}/intelligence")["history"][0]["score"]["model"]==policy["version"]
                mobile()
                api.check("G2 detail to Lead evidence; preview then explicit save uses selected model")
                p.goto(api.BASE+"/?ui=react#/leads")
                p.get_by_role("button",name="Hàng đợi chăm sóc",exact=True).click()
                expect(ui.locator("tbody tr").first).to_be_visible()
                expect(button("Tra kho tri thức")).to_have_count(0)
                mobile()
                api.check("Care queue loads; no KB action for unready leads")
            advisor=browser.new_page()
            sign_in(advisor,"qa_other","/?ui=react#/inbox")
            expect(advisor.locator(".lc")).to_contain_text("Chưa có hội thoại phù hợp.")
            assert advisor.request.get(api.BASE+"/api/live/channels").status==403
            assert advisor.request.get(api.BASE+f"/api/conversations/{thread}/messages").status==404
            assert not errors, errors
            api.check("Advisor scope; no JS or CSP errors in Admin flows")
        except Exception:
            print("PAGE", p.url, p.locator("body").inner_text()[-700:], errors[:2])
            raise
        finally:
            browser.close()

if __name__=="__main__":
    with TemporaryDirectory(prefix="react-g4-") as folder, patch.dict(os.environ, {
        "Live__Mode":"Sandbox", "Live__OwnerUsername":"admin", "LIVE_REPLAY_IMPORT_ENABLED":"true",
        "LEAD_SCORING_ENABLED":"true", "EulerAlerts__Manage":"false", "EulerWebhook__AutoConnect":"false",
        "CARE_COPILOT_ENABLED":"true", "PostLiveAI__Enabled":"false", "AI_TAGGING_ENABLED":"false", "TRANSCRIPTION_ENABLED":"false"
    }):
        run(Path(folder))
