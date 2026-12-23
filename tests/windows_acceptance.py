"""Check the recovered Cloud changes against a Windows Release build and disposable SQLite data."""

from contextlib import closing, contextmanager
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

import smoke_api as api

WEB = api.ROOT / "src" / "DKHLX.Web"
APP = ["dotnet", os.getenv("DKHLX_TEST_DLL") or str(WEB / "bin" / "Release" / "net10.0" / "DKHLX.Web.dll")]


@contextmanager
def server(folder, environment="Development", *, startup_steps=100):
    with socket.socket() as port:
        port.bind(("127.0.0.1", 0))
        api.BASE = f"http://127.0.0.1:{port.getsockname()[1]}"
    env = {
        **os.environ,
        "DataDir": str(folder / "data"),
        "DOTNET_ENVIRONMENT": environment,
        "ASPNETCORE_ENVIRONMENT": environment,
        "ASPNETCORE_URLS": api.BASE,
        "Bootstrap__Username": "admin",
        "Bootstrap__Password": api.PASS,
        "Intake__Token": api.TOKEN,
        "Intake__OwnerUsername": "admin",
        "GoogleCalendar__ClientId": "",
        "GoogleCalendar__ClientSecret": "",
        "GoogleCalendar__RefreshToken": "",
        "GoogleCalendar__CalendarId": "",
        "GoogleCalendar__InstanceId": "",
    }
    log = folder / "server.log"
    with log.open("wb") as output:
        proc = subprocess.Popen(APP, cwd=WEB, env=env, stdout=output, stderr=subprocess.STDOUT)
        try:
            for _ in range(startup_steps):
                if proc.poll() is not None:
                    raise RuntimeError(f"Server exited with {proc.returncode}")
                try:
                    with urllib.request.urlopen(api.BASE + "/health", timeout=1) as response:
                        if response.status == 200:
                            break
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(0.2)
            else:
                raise RuntimeError("Server startup timed out")
            yield env
        except Exception:
            print(log.read_text(encoding="utf-8", errors="replace")[-4000:], flush=True)
            raise
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()


def backup_command(env, *args, error=None):
    result = subprocess.run(
        [*APP, *map(str, args)], cwd=WEB, env=env, capture_output=True, timeout=30
    )
    if error:
        assert result.returncode and error.encode() in result.stderr, result.stderr
    else:
        assert result.returncode == 0, result.stderr


def standalone_balance(path):
    assert not any(Path(f"{path}{suffix}").exists() for suffix in ("-wal", "-shm"))
    with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro&immutable=1", uri=True)) as db:
        assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        return db.execute("SELECT SUM(Amount) FROM Payments").fetchone()[0]


def browser_and_backup(folder):
    from playwright.sync_api import expect, sync_playwright

    snapshot = folder / "snapshot.db"
    database = folder / "data" / "dkhlx.db"
    with server(folder) as env, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        print(f"Microsoft Edge {browser.version}, local Release backend", flush=True)
        page = browser.new_page(viewport={"width": 1440, "height": 960})

        def sign_in(target, username, password=api.PASS):
            target.goto(api.BASE + "/Login")
            target.get_by_label("Tên đăng nhập").fill(username)
            target.get_by_label("Mật khẩu").fill(password)
            target.get_by_role("button", name="Đăng nhập").click()

        def save():
            page.get_by_role("button", name="Lưu", exact=True).click()
            expect(page.get_by_role("dialog")).not_to_be_visible()

        page.goto(api.BASE + "/Login")
        expect(page.locator(".validation-summary-valid")).to_have_count(0)
        sign_in(page, "admin", "QA-invalid-password")
        expect(page.get_by_role("alert")).to_be_visible()
        sign_in(page, "admin")
        expect(page.get_by_text("Lead tháng này", exact=True)).to_be_visible()
        api.check("Live Edge: clean login page, visible invalid-password error, dashboard after login")

        page.get_by_role("button", name="Đối tác", exact=True).click()
        expect(page.get_by_role("heading", name="Đơn vị ghi danh / đào tạo", exact=True)).to_be_visible()
        page.get_by_role("button", name="+ Thêm đối tác", exact=True).click()
        page.get_by_label("Tên đơn vị", exact=True).fill("QA Đối tác")
        save()
        partner = page.get_by_role("row").filter(has_text="QA Đối tác")
        partner.get_by_role("button", name="Sửa", exact=True).click()
        page.get_by_label("Địa chỉ", exact=True).fill("Địa chỉ thử")
        save()
        expect(partner.get_by_text("Địa chỉ thử", exact=True)).to_be_visible()
        api.check("Live Edge: partner navigation loads and Admin can create and edit a partner")

        page.get_by_role("button", name="Lead", exact=True).click()
        search = page.get_by_placeholder("Tìm tên, số điện thoại...")
        submit = page.get_by_role("button", name="Tìm", exact=True)
        status = page.locator(".toolbar select")
        kanban = page.get_by_role("button", name="Kanban", exact=True)
        expect(search).to_be_visible()
        for width in (1440, 900, 390, 320):
            page.set_viewport_size({"width": width, "height": 960})
            field_box, submit_box = search.bounding_box(), submit.bounding_box()
            field_bottom = field_box["y"] + field_box["height"]
            assert abs(field_box["y"] - submit_box["y"]) <= 2, (width, field_box, submit_box)
            assert submit_box["x"] >= field_box["x"] + field_box["width"], width
            if width >= 900:
                for control in (status, kanban):
                    assert abs(field_box["y"] - control.bounding_box()["y"]) <= 2, width
            else:
                status_box = status.bounding_box()
                assert status_box["y"] >= field_bottom and status_box["width"] >= 150, width
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        page.set_viewport_size({"width": 1440, "height": 960})
        search.fill("QA no matching result")
        with page.expect_response(lambda response: "/api/leads?q=QA%20no%20matching%20result" in response.url):
            submit.click()
        expect(page.get_by_text("Chưa có dữ liệu phù hợp.", exact=True)).to_be_visible()
        search.fill("")
        with page.expect_response(lambda response: "/api/leads?q=&" in response.url):
            submit.click()
        api.check("Live Edge: Lead search stays aligned at 1440, 900, 390 and 320 px and submits its query")

        page.get_by_role("button", name="+ Thêm Lead").click()
        page.get_by_label("Họ tên").fill("QA Windows")
        page.get_by_label("Số điện thoại", exact=True).fill("0900000301")
        save()
        page.get_by_role("button", name="QA Windows", exact=True).click()
        page.get_by_role("button", name="Ghi danh", exact=True).click()
        page.get_by_label("Học phí thỏa thuận (VND)").fill("1000000")
        save()
        expect(page.get_by_role("heading", name="Lộ trình học viên")).to_be_visible()
        expect(page.locator("#page-title")).to_have_text("Học viên")
        expect(page.locator('#navigation [data-view="students"]')).to_have_class("active")
        page.get_by_role("button", name="Tài chính", exact=True).last.click()
        expect(page.get_by_role("heading", name="Hồ sơ tài chính")).to_be_visible()
        expect(page.locator("#page-title")).to_have_text("Tài chính")
        page.get_by_role("button", name="+ Giao dịch").click()
        page.get_by_label("Phương thức", exact=True).select_option("Cash")
        page.get_by_label("Số tiền (VND)").fill("400000")
        page.get_by_label("Mã chứng từ / giao dịch").fill("QA-WIN-01")
        save()
        expect(page.get_by_text("QA-WIN-01", exact=True)).to_be_visible()
        api.check("Live Edge: create Lead, enroll, check navigation and record 400,000 VND")

        admin = api.Client()
        admin.login("admin")
        row = admin.get("/finance")["rows"][0]
        assert row["tuitionPaid"] == 400000 and row["tuitionRemaining"] == 600000
        enrollment = row["id"]
        record = {
            "enrollmentId": enrollment, "kind": "TuitionReceipt", "recipient": "DKHLX", "method": "Cash",
            "amount": 200000, "paidAt": api.NOW, "operationId": str(uuid.uuid4()),
            "reference": "QA-WIN-02", "notes": "Synthetic Windows QA",
        }
        admin.post("/finance/payments", {**record, "amount": 700000}, expected=400)
        api.check("API: balance is 600,000 VND and an overpayment is rejected")

        contact = admin.get("/contacts?q=QA%20Windows")["rows"][0]["id"]
        admin.post("/admin/users", {
            "username": "qa_mobile", "displayName": "QA Mobile", "password": api.PASS,
            "role": "Student", "contactId": contact,
        })
        mobile = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        sign_in(mobile, "qa_mobile")
        expect(mobile.get_by_role("heading", name="Các lần ghi danh của tôi")).to_be_visible()
        mobile.get_by_role("button", name="Xem chi tiết").click()
        expect(mobile.get_by_role("heading", name="Học phí", exact=True)).to_be_visible()
        expect(mobile.get_by_text("Phí giới thiệu", exact=True)).to_have_count(0)
        assert mobile.evaluate("document.documentElement.scrollWidth === innerWidth")
        browser.close()
        api.check("Live Edge: Student portal at 390 px, no referral amounts or horizontal overflow")

        backup_command(env, "backup", snapshot)
        assert standalone_balance(snapshot) == 400000
        api.check("Online backup contains 400,000 VND and passes integrity checks")
        first = admin.post("/finance/payments", record)
        retry = admin.post("/finance/payments", record)
        assert retry["duplicate"] and retry["id"] == first["id"]
        for patch in ({"notes": "Changed"}, {"reference": "Changed"}, {"paidAt": "2020-01-01T00:00:00Z"}):
            admin.post("/finance/payments", {**record, **patch}, expected=400)
        api.check("Exact payment retry is idempotent; changed notes, reference or date are rejected")

    with closing(sqlite3.connect(database)) as db:
        assert db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0] == 0
    assert not Path(f"{database}-wal").exists() and not Path(f"{database}-shm").exists()
    backup_command(env, "restore", snapshot, error="explicitly confirm offline")
    sidecar = Path(f"{snapshot}-wal")
    sidecar.touch()
    try:
        backup_command(env, "restore", snapshot, "--confirm-offline", error="Backup sidecars exist")
    finally:
        sidecar.unlink()
    backup_command(env, "restore", snapshot, "--confirm-offline")
    assert standalone_balance(database) == 400000
    previous, = database.parent.glob("dkhlx.db.pre-restore-*")
    assert standalone_balance(previous) == 600000
    backup_command(env, "restore", previous, "--confirm-offline")
    assert standalone_balance(database) == 600000
    api.check("Offline restore checks confirmation and sidecars; restored 400,000 VND and rolled back to 600,000 VND")


if __name__ == "__main__":
    assert Path(APP[1]).is_file(), "Build Release first"
    with tempfile.TemporaryDirectory(prefix="dkhlx-win-smoke-") as directory, server(Path(directory)):
        api.run()
    with tempfile.TemporaryDirectory(prefix="dkhlx-win-acceptance-") as directory:
        browser_and_backup(Path(directory))
    print(f"PASS: {api.count} Windows checks with synthetic data.", flush=True)
