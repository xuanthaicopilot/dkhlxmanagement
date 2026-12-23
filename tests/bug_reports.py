"""Bug tracker V1 on a loopback Release host with disposable synthetic SQLite only."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import tempfile
import uuid

import windows_acceptance as qa

api = qa.api
BASE = "/bug-reports"


def payload(**kwargs):
    return {
        "operationId": str(uuid.uuid4()), "title": "QA Giữ dữ liệu khi quay lại", "area": "students",
        "severity": "P2", "steps": "Mở hồ sơ giả. Lưu rồi quay lại.",
        "expected": "Màn hình giữ phần đang chọn.", "actual": "Màn hình trở về danh sách.",
        "evidenceRef": "RUN:QA-TRACKER", "caseRef": "QA-TRACKER-001",
    } | kwargs


def user(name):
    client = api.Client()
    assert client.login(name)["role"]
    return client


def cases():
    admin = user("admin")
    for name, role in [("qa_bug_advisor","Advisor"),("qa_bug_finance","Finance"),("qa_bug_coord","Coordinator")]:
        admin.post("/admin/users", {"username": name, "displayName": name, "role": role, "password": api.PASS})
    advisor = user("qa_bug_advisor")
    finance = user("qa_bug_finance")
    coordinator = user("qa_bug_coord")
    anon = api.Client()
    anon.get(BASE, expected=401)
    anon.post(BASE, payload(), expected=401)
    advisor.post(BASE, payload(), csrf=False, expected=400)
    api.check("anonymous read/write denied; authenticated write requires CSRF")

    data = payload()
    out = advisor.post(BASE, data, expected=201)
    id = out["id"]
    route = f"{BASE}/{id}"
    assert out["status"] == "New"
    assert advisor.post(BASE, data)["id"] == id
    advisor.post(BASE, data | {"title": "QA changed payload"}, expected=409)
    api.check("ticket receipt, identical retry idempotence, changed payload rejected")

    assert advisor.get(BASE)["total"] == 1
    assert finance.get(BASE)["total"] == 0
    finance.get(route, expected=404)
    advisor.put(route+"/triage", {"version":out["version"]}, expected=403)
    own = advisor.get(route)
    assert list(own.keys()) == ["report"]
    assert not {"reporterId","operationId","version","rootCause","impact","progress","history"} & own["report"].keys()
    assert admin.get(route)["reporter"] == "qa_bug_advisor"
    api.check("scope: reporter own; peer sees nothing; administrative details never returned to reporter")

    for kwargs in [
        {"title":" "}, {"area":"#leads/1"},
        {"actual":"Ký tự điều khiển: \x00"}, {"steps":"X"*1201}
    ]:
        finance.post(BASE, payload(**kwargs), expected=400)
    assert finance.get(BASE)["total"] == 0
    api.check("blank, oversize, invalid route and control character validation retained")

    # All values are synthetic. Reports are private plain text; do not infer PII from content patterns.
    specific = payload(steps="Production, 2026-12-15 13:00 giờ Việt Nam, mã hồ sơ 000123456789.",
        actual="Lead giả 0900 000 321, qa@example.invalid, https://example.invalid/case. <b>Đoạn minh họa</b>",
        caseRef="UI-LEAD-02-01", evidenceRef="CASE 000123456789")
    specific_id = finance.post(BASE, specific, expected=201)["id"]
    finance_receipt = finance.get(f"{BASE}/{specific_id}")["report"]
    assert all(finance_receipt[k] == specific[k] for k in ["steps","actual","caseRef","evidenceRef"])
    assert admin.get(f"{BASE}/{specific_id}")["report"]["actual"] == specific["actual"]
    advisor.get(f"{BASE}/{specific_id}", expected=404)
    api.check("timestamps, synthetic case details, URLs and arbitrary ref text saved; peer denied")

    def triage(status, **extra):
        v = admin.get(route)["version"]
        return {"status":status,"severity":"P1","version":v,"note":"Cập nhật QA."} | extra

    admin.put(route+"/triage",triage("NeedsDiscussion"),expected=400)
    stale = admin.get(route)["version"]
    admin.put(route+"/triage",triage("NeedsDiscussion",nextDecision="Giữ tab cũ hay mở chi tiết?",impact="Nhân viên mất ngữ cảnh." ))
    assert admin.get(BASE+"?status=NeedsDiscussion&severity=P1&area=students")["total"] == 1
    assert admin.get(BASE+"?status=New")["total"] == 1
    admin.put(route+"/triage",triage("Fixing",version=stale),expected=409)
    assert advisor.get(route)["report"]["status"] == "NeedsDiscussion"
    api.check("Cần bàn requires decision, appears in filtered list, and rejects stale updates")

    admin.put(route+"/triage",triage("Fixing",progress="Đã tái hiện trong QA."))
    admin.put(route+"/triage",triage("ReadyForRetest"),expected=400)
    fix = {"rootCause":"Mất trạng thái tab.", "impact":"Phải mở lại hồ sơ.", "fixRef":"GIT:abcdef12",
           "progress":"Giữ trạng thái màn hình."}
    admin.put(route+"/triage",triage("ReadyForRetest",**fix))
    admin.put(route+"/triage",triage("Closed",**fix),expected=400)
    admin.put(route+"/triage",triage("Closed",**fix,verification="Lặp lại với dữ liệu giả; giữ đúng tab."))
    assert admin.get(route)["report"]["status"] == "Closed"
    admin.put(route+"/triage",triage("Fixing"),expected=400)
    admin.put(route+"/triage",triage("Reopened",**fix,verification="Bằng chứng cũ"))
    detail = admin.get(route)
    assert detail["report"]["status"] == "Reopened" and not detail["verification"]
    assert [h["status"] for h in detail["history"]] == ["Reopened","Closed","ReadyForRetest","Fixing","NeedsDiscussion","New"]
    assert set(r["action"] for r in admin.get("/admin/audit")["rows"]
               if r["entity"]=="BugReport" and r["recordId"]==str(id)) == {"Create","Triage"}
    api.check("triage gates, reopening, chronological append-only history and global audit")

    duplicate = payload(title="QA Gửi lại song song")
    other_cookie = user("qa_bug_coord")

    def attempt(c):
        return c.post(BASE, duplicate, expected=201)
    # Both requests use same reporter and key. Exactly one receives 201, and the other 200.
    def parallel(c):
        try:
            return 201, attempt(c)["id"]
        except AssertionError as error:
            assert "expected 201, got 200" in str(error),error
            return 200, c.post(BASE,duplicate)["id"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(parallel,[coordinator,other_cookie]))
    assert sorted(code for code,_ in results)==[200,201] and len({i for _,i in results})==1
    assert coordinator.get(BASE)["total"] == 1
    api.check("simultaneous duplicate operation creates exactly one ticket")

    advisor_id = admin.get("/admin/users")
    advisor_id = next(u["id"] for u in advisor_id if u["userName"]=="qa_bug_advisor")
    admin.post("/admin/users/"+advisor_id+"/disable")
    advisor.get(route,expected=401)
    api.check("disabled reporter cookie cannot read prior tickets")
    # External authenticated users can report their own app issue without app-record visibility expansion.
    contact = admin.post("/contacts",{"name":"QA Bug Reporter","phone":"0900000381"})["id"]
    partner = admin.post("/partners",{"name":"QA Bug Partner","active":True})["id"]
    for name,role,link in [
        ("qa_bug_student","Student",{"contactId":contact}),
        ("qa_bug_partner","Partner",{"partnerId":partner})
    ]:
        admin.post("/admin/users",{"username":name,"displayName":name,"role":role,"password":api.PASS,**link})
        portal = user(name)
        created = portal.post(BASE,payload(title="QA Cổng thông tin",area="portal"),expected=201)
        assert portal.get(BASE)["total"] == 1
        assert portal.get(BASE+"/"+str(created["id"]))["report"]["area"] == "portal"
        portal.get(route,expected=404)
    api.check("Student and Partner can report portal bugs and see only own tickets")
    return id


def browser(screenshot=None):
    from playwright.sync_api import sync_playwright, expect
    with sync_playwright() as pw:
        path=os.getenv("DKHLX_TEST_BROWSER")
        b=pw.chromium.launch(**({"executable_path":path} if path else {"channel":"msedge"}))
        p=b.new_page(viewport={"width":390,"height":844}); errors=[]
        p.on("pageerror",lambda err: errors.append(str(err)))
        p.goto(api.BASE+"/Login?ui=razor")
        p.get_by_label("Tên đăng nhập").fill("admin")
        p.get_by_label("Mật khẩu").fill(api.PASS)
        p.get_by_role("button",name="Đăng nhập",exact=True).click()
        p.goto(api.BASE+"/?ui=razor#/leads")
        p.get_by_role("button",name="+ Thêm Lead",exact=True).click()
        original=p.locator("#modal")
        original.get_by_label("Họ tên").fill("QA Dữ liệu nháp")
        original.get_by_role("button",name="Báo lỗi",exact=True).click()

        report=p.locator("#bug-report-dialog")
        expect(report).to_be_visible()
        expect(report.get_by_label("Chức năng")).to_have_value("leads")
        report.get_by_label("Tóm tắt lỗi").fill("QA Thử báo lỗi trên điện thoại")
        report.get_by_label("Bạn đã thao tác gì?").fill("Production, 2026-12-15 13:00 giờ Việt Nam, mã 000123456789.")
        report.get_by_label("Bạn mong đợi điều gì?").fill("Có thể quay về biểu mẫu.")
        report.get_by_label("Thực tế xảy ra điều gì?").fill("Ca thử giao diện dùng dữ liệu giả. <b>Văn bản thuần</b>")
        report.get_by_role("button",name="Gửi báo lỗi",exact=True).click()
        expect(report.get_by_role("status")).to_contain_text("Đã ghi nhận BUG-")
        report.get_by_role("button",name="Về công việc",exact=True).click()
        expect(original.get_by_label("Họ tên")).to_have_value("QA Dữ liệu nháp")
        original.get_by_role("button",name="Hủy",exact=True).click()
        p.locator("#business-confirmation-accept").click()
        expect(original).not_to_be_visible()

        p.goto(api.BASE+"/?ui=razor#/bug-reports")
        expect(p.get_by_role("heading",name="Nhật ký báo lỗi",exact=True).last).to_be_visible()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.get_by_role("button",name="QA Thử báo lỗi trên điện thoại",exact=True).click()
        expect(p.get_by_role("heading",name="Tái hiện lỗi")).to_be_visible()
        expect(p.get_by_text("<b>Văn bản thuần</b>",exact=False)).to_be_visible()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.get_by_role("button",name="Cập nhật xử lý",exact=True).click()
        original.get_by_label("Trạng thái").select_option("NeedsDiscussion")
        original.get_by_label("Phương án hoặc câu hỏi cần bàn").fill("Có cần giữ bản nháp khi đóng tab?")
        original.get_by_label("Lý do cập nhật").fill("Đưa vào phiên thảo luận QA.")
        original.get_by_role("button",name="Lưu",exact=True).click()
        expect(p.get_by_text("Có cần giữ bản nháp khi đóng tab?",exact=True)).to_be_visible()
        p.reload()
        expect(p.get_by_text("Có cần giữ bản nháp khi đóng tab?",exact=True)).to_be_visible()
        if screenshot:
            p.screenshot(path=screenshot,full_page=True)
        assert not errors, errors
        b.close()
    api.check("real Chromium 390px: nested-report draft survives, receipt, triage, deep-link reload, no overflow")


def checkpoint(path):
    # Test helper: the release runbook also requires stopped writers and no sidecars.
    # Restarts can put the database back in WAL mode even on a graceful shutdown.
    with closing(sqlite3.connect(path)) as con:
        assert con.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0
        assert con.execute("PRAGMA journal_mode=DELETE").fetchone()==("delete",)


def migration(folder, env, known_id):
    path=folder/"data"/"dkhlx.db"
    with closing(sqlite3.connect(path)) as con:
        before = con.execute("SELECT Id,Version FROM Schema").fetchall()
        items = con.execute("SELECT COUNT(*) FROM AspNetUsers").fetchone()
        assert con.execute("SELECT COUNT(*) FROM BugReports WHERE Id=?",(known_id,)).fetchone()==(1,)
        # Recreate legacy shape on a disposable DB only.
        con.executescript("DROP TABLE BugReportEvents; DROP TABLE BugReports;")
        assert con.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0
    with qa.server(folder):
        admin=user("admin")
        admin.get(BASE,expected=503)
        assert b'bug-report-open' not in admin.request("/",raw=True)
    checkpoint(path)
    backup = folder/"before-bug-reports.db"
    qa.backup_command(env,"migrate-bug-reports",backup,"--confirm-offline")
    again = folder/"already-installed.db"
    qa.backup_command(env,"migrate-bug-reports",again,"--confirm-offline")
    assert not again.exists()
    with closing(sqlite3.connect(backup)) as con:
        assert con.execute("PRAGMA integrity_check").fetchone()==("ok",)
        assert not con.execute("SELECT 1 FROM sqlite_schema WHERE name='BugReports'").fetchall()
    with qa.server(folder):
        admin=user("admin")
        assert admin.get(BASE)["total"]==0
        assert b'bug-report-open' in admin.request("/",raw=True)
    with closing(sqlite3.connect(path)) as con:
        assert con.execute("SELECT Id,Version FROM Schema").fetchall()==before
        assert con.execute("SELECT COUNT(*) FROM AspNetUsers").fetchone()==items
        assert con.execute("PRAGMA foreign_key_check").fetchall()==[]
    checkpoint(path)
    qa.backup_command(env,"restore",backup,"--confirm-offline")
    with qa.server(folder):
        admin=user("admin")
        admin.get(BASE,expected=503)
        assert admin.get("/me")["role"]=="Admin"
    api.check("old SQLite disables tracker; offline backup/migrate, idempotent rerun and restore preserve base schema/users")


if __name__ == "__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--browser",action="store_true")
    p.add_argument("--screenshot")
    args=p.parse_args()
    with tempfile.TemporaryDirectory(prefix="dkhlx-bug-qa-") as temporary:
        workspace=Path(temporary)
        with qa.server(workspace) as env:
            known=cases()
            if args.browser: browser(args.screenshot)
        migration(workspace,env,known)
