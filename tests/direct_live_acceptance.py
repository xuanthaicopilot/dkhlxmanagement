"""Exercise direct TikTok LIVE connect/disconnect against Release host and SQLite."""
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from unittest.mock import patch

import windows_acceptance as qa


MOCK_WORKER = r"""
import { createInterface } from 'node:readline';
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
for await (const line of rl) {
  if (!line.trim()) continue;
  const msg = JSON.parse(line);
  if (msg.cmd === 'connect') {
    const uid = msg.uniqueId;
    emit({ t: 'status', uniqueId: uid, status: 'connecting', roomId: '', error: '' });
    emit({ t: 'status', uniqueId: uid, status: 'connected', roomId: '7999000111222', startTime: Math.floor(Date.now() / 1000) - 5, error: '' });
    for (const [kind, content] of [['Join', 'Vào phòng LIVE'], ['Like', 'Thả 6 tim'], ['Gift', 'Tặng quà']]) {
      emit({ t: 'event', uniqueId: uid, roomId: '7999000111222', kind, content,
        sourceEventId: 'event-' + kind, occurredAt: new Date().toISOString() });
    }
    emit({
      t: 'event',
      uniqueId: uid,
      roomId: '7999000111222',
      kind: 'Comment',
      sourceEventId: 'direct-msg-1',
      externalUserId: '8888777766665555',
      username: 'khach_thu',
      displayName: 'Khách Trực Tiếp',
      content: 'Học bằng B tự động học phí bao nhiêu?',
      occurredAt: new Date().toISOString()
    });
  } else if (msg.cmd === 'disconnect') {
    emit({ t: 'status', uniqueId: msg.uniqueId || 'kenh_thu', status: 'idle', roomId: '', error: '' });
  } else if (msg.cmd === 'stop') {
    break;
  }
}
"""


def poll(fn, timeout=20):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        v = fn()
        if v:
            return v
        time.sleep(0.15)
    raise AssertionError("Timed out waiting for condition")


def check_disabled_mode(folder):
    with qa.server(folder):
        admin = qa.api.Client()
        admin.login("admin")
        admin.post("/live/connect", {"uniqueId": "@kenh_thu"}, expected=503)
        qa.api.check("Direct live connect returns 503 when Live:Mode is Disabled")


def check_sandbox_flow(folder):
    worker_script = folder / "mock-live-worker.mjs"
    worker_script.write_text(MOCK_WORKER, encoding="utf-8")
    with patch.dict(os.environ, {
        "Live__Mode": "Sandbox",
        "Live__OwnerUsername": "admin",
        "Live__WorkerScript": str(worker_script),
    }), qa.server(folder):
        admin = qa.api.Client()
        admin.login("admin")

        qa.api.Client().get("/live/direct-status", expected=401)
        admin.post("/admin/users", {"username": "qa_advisor_live", "displayName": "Advisor", "role": "Advisor", "password": qa.api.PASS})
        advisor = qa.api.Client()
        advisor.login("qa_advisor_live")
        advisor.post("/live/connect", {"uniqueId": "kenh_thu"}, expected=403)
        admin.post("/live/connect", {"uniqueId": "kenh_thu"}, csrf=False, expected=400)
        admin.post("/live/connect", {"uniqueId": "bad handle!"}, expected=400)

        res = admin.post("/live/connect", {"uniqueId": "https://www.tiktok.com/@Kenh_Thu/live"})
        assert res["uniqueId"] == "kenh_thu"

        poll(lambda: admin.get("/live/direct-status").get("active", {}).get("status") == "connected")
        poll(lambda: (
            admin.get("/integrations/status")["pending"] == 0
            and any(s["comments"] == 1 and s["newLeads"] == 0 for s in admin.get("/live/sessions"))
            and admin.get("/live/quarantine")["count"] == 1
        ))

        sessions = admin.get("/live/sessions")
        assert sessions[0]["externalRoomId"] == "7999000111222"
        assert sessions[0]["comments"] == 1
        assert sessions[0]["newLeads"] == 0
        assert admin.get("/leads")["total"] == 0
        candidate = admin.get("/live/quarantine")["rows"][0]
        assert candidate["service"] == "B tự động"
        assert candidate["externalUserId"] == "8888777766665555"

        with closing(sqlite3.connect(folder / "data" / "dkhlx.db")) as db:
            assert db.execute("SELECT Kind FROM LiveInteractions ORDER BY Kind").fetchall() == [("Comment",),("Gift",),("Join",)]
            db.execute("""INSERT INTO LiveInteractions
                (LiveSessionId,ClientId,SourceEventId,ExternalUserId,Username,DisplayName,Kind,Content,OccurredAt,
                 ReceivedAt,State,Attempts,NextAttemptAt,ErrorCode,Reason,CreatedContact,CreatedLead,Answered)
                SELECT LiveSessionId,ClientId,'legacy-gift','','','','Gift','Tặng quà',OccurredAt,
                 ReceivedAt,'DeadLetter',0,NextAttemptAt,'','',0,0,0 FROM LiveInteractions""")
            db.commit()
        session_id=sessions[0]["id"]
        history=admin.get(f"/live/sessions/{session_id}")
        assert sorted(x["kind"] for x in history["rows"])==["Comment","Gift","Gift","Join"] and history["failed"]==1
        channel_id=res["channelId"]
        credential=admin.post("/integrations/clients",{"channelId":channel_id,"name":"QA","scopes":["live.events.write"],"days":1})
        route=f"/api/live/channels/{channel_id}"
        advisor.request(route,"DELETE",expected=403)
        admin.request(route,"DELETE",csrf=False,expected=400)
        admin.request(route,"DELETE",expected=204)
        admin.request(route,"DELETE",expected=204)
        assert not admin.get("/live/channels") and not admin.get("/live/direct-status")["channels"]
        assert admin.get("/live/sessions")[0]["channelName"]=="@kenh_thu"
        assert admin.get(f"/live/sessions/{session_id}")["rows"]==history["rows"]
        assert admin.get("/leads")["total"]==0 and admin.get("/live/quarantine")["count"]==1
        headers={"Authorization":"Bearer "+credential["token"],"X-Request-Time":str(int(time.time()))}
        intake=qa.api.Client()
        intake.get("/intake/live/channel",headers=headers,expected=401)
        restored=admin.post("/live/channels",{"channelExternalId":"kenh_thu","username":"kenh_thu","displayName":"@kenh_thu"})
        assert restored["id"]==channel_id
        admin.put(f"/live/channels/{channel_id}",{"enabled":True})
        intake.get("/intake/live/channel",headers=headers,expected=401)
        with closing(sqlite3.connect(folder / "data" / "dkhlx.db")) as db:
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
            assert db.execute("SELECT Enabled FROM IntegrationClients WHERE Id=?", (credential["id"],)).fetchone()==(0,)
            assert db.execute("SELECT COUNT(*) FROM LiveInteractions WHERE Kind='Gift'").fetchone()==(2,)

        qa.api.check("LIVE lists supported interactions; deleting the connection revokes credentials and preserves session and quarantine history")


def check_browser_connect(folder):
    from playwright.sync_api import expect, sync_playwright

    worker_script = folder / "mock-live-worker-ui.mjs"
    worker_script.write_text(MOCK_WORKER, encoding="utf-8")
    with patch.dict(os.environ, {
        "Live__Mode": "Sandbox",
        "Live__OwnerUsername": "admin",
        "Live__WorkerScript": str(worker_script),
    }), qa.server(folder), sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 1280, "height": 880})
        errors = []
        page.on("pageerror", lambda exc: errors.append(type(exc).__name__))
        page.goto(qa.api.BASE + "/Login?ui=razor")
        page.get_by_label("Tên đăng nhập").fill("admin")
        page.get_by_label("Mật khẩu").fill(qa.api.PASS)
        page.get_by_role("button", name="Đăng nhập", exact=True).click()
        page.get_by_role("button", name="TikTok LIVE", exact=True).click()

        page.get_by_label("Tên kênh TikTok LIVE").fill("@Kenh_Thu")
        page.get_by_role("button", name="Kết nối", exact=True).click()
        expect(page.get_by_text("● Đang live @kenh_thu", exact=True).first).to_be_visible()
        expect(page.get_by_role("button", name="7999000111222", exact=True)).to_be_visible()

        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

        page.get_by_role("button", name="Ngắt", exact=True).first.click()
        expect(page.get_by_text("Chưa kết nối", exact=True).first).to_be_visible()
        page.get_by_role("button", name="Xóa kết nối", exact=True).click()
        page.locator("#business-confirmation-accept").click()
        expect(page.get_by_role("button", name="Xóa kết nối", exact=True)).to_have_count(0)
        room=page.get_by_role("button", name="7999000111222", exact=True)
        expect(room).to_be_visible()
        room.click()
        expect(page.get_by_role("columnheader", name="Nội dung", exact=True)).to_be_visible()
        expect(page.get_by_text("Học bằng B tự động học phí bao nhiêu?", exact=True)).to_be_visible()
        expect(page.get_by_text("Tặng quà", exact=True)).to_be_visible()
        assert not errors, errors
        browser.close()
        qa.api.check("Live Edge: connect, disconnect, remove the channel and reopen its comment history")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-direct-disabled-") as d1:
        check_disabled_mode(Path(d1))
    with tempfile.TemporaryDirectory(prefix="dkhlx-direct-sandbox-") as d2:
        check_sandbox_flow(Path(d2))
    with tempfile.TemporaryDirectory(prefix="dkhlx-direct-ui-") as d3:
        check_browser_connect(Path(d3))
    print("PASS: direct TikTok LIVE connect/disconnect acceptance checks passed.")
