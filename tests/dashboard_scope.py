"""Dashboard/lists consistency against a Release host using a disposable SQLite DB."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import os
import sqlite3
import urllib.parse

from windows_acceptance import api, server


def run(folder):
    admin = api.Client()
    admin.login("admin")
    owners = {}
    for username in ("qa_dash_owner", "qa_dash_peer"):
        owners[username] = admin.post("/admin/users", {
            "username": username, "displayName": username, "role": "Advisor", "password": api.PASS})["id"]

    mine = api.Client()
    mine.login("qa_dash_owner")
    for n, (username, history) in enumerate([
            ("qa_dash_owner", False), ("qa_dash_owner", True), ("qa_dash_peer", False)], 1):
        new = admin.post("/leads", {"name": f"Lead tổng quan {n}", "phone": f"090001520{n}",
            "source": "QA", "service": "A1", "ownerId": owners[username]})
        if history:
            with sqlite3.connect(folder / "data" / "dkhlx.db") as conn:
                cursor = conn.execute("UPDATE Leads SET CreatedAt = '2020-01-01 10:00:00' WHERE Id=?", (new["id"],))
                assert cursor.rowcount == 1
    today = datetime.now(timezone(timedelta(hours=7))).replace(hour=14, minute=0, second=0, microsecond=0)
    for username in owners:
        admin.post("/activities", {"title": "Công việc hôm nay " + username,
            "kind": "Other", "ownerId": owners[username], "dueAt": today.isoformat()})
    overview = mine.get("/dashboard")
    assert overview["leadPeriod"] == "all"
    assert overview["leads"] == 1 and overview["newLeads"] == 2
    assert overview["leadMonthFrom"].endswith("Z")
    for period in ("all", "month", "week", "today"):
        view = mine.get("/dashboard?leadPeriod=" + period)
        assert view["leadPeriod"] == period
        assert view["leads"] == overview["leads"] and view["newLeads"] == overview["newLeads"]
        assert sum(x["count"] for x in view["stages"]) == (2 if period == "all" else 1)
    assert mine.get("/leads?" + urllib.parse.urlencode({"from": overview["leadMonthFrom"]}))["total"] == overview["leads"]
    assert mine.get("/leads?status=New")["total"] == overview["newLeads"]
    assert mine.get("/leads?" + urllib.parse.urlencode({"from": overview["leadMonthFrom"], "status":"Converted"}))["total"] == overview["converted"]
    assert [r["ownerId"] for r in mine.get("/activities?queue=today")] == [owners["qa_dash_owner"]]
    mine.get("/dashboard?leadPeriod=tamper", expected=400)
    api.Client().get("/dashboard", expected=401)
    api.check("Dashboard dates and drill-down counts match scoped lists; Today's tasks never exposes peer tasks")

def browser_run():
    from playwright.sync_api import expect, sync_playwright

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        page = browser.new_page()
        page.goto(api.BASE + "/Login")
        page.get_by_label("Tên đăng nhập").fill("qa_dash_owner")
        page.get_by_label("Mật khẩu").fill(api.PASS)
        page.get_by_role("button", name="Đăng nhập").click()
        expect(page.locator("#profile")).not_to_be_empty()
        page.goto(api.BASE + "/#/dashboard")
        panel = page.locator(".panel").filter(has=page.get_by_role("heading", name="Trạng thái Lead", exact=True))
        expect(panel.locator(".bar-row strong")).to_have_text("2")
        panel.get_by_label("Kỳ thống kê trạng thái Lead").select_option("today")
        expect(panel.locator(".bar-row strong")).to_have_text("1")
        expect(page.get_by_text("Công việc hôm nay qa_dash_owner", exact=False)).to_have_count(1)
        expect(page.get_by_text("Công việc hôm nay qa_dash_peer", exact=False)).to_have_count(0)
        page.get_by_role("button", name="Mở công việc hôm nay").click()
        expect(page.get_by_role("button", name="Hôm nay", exact=True)).to_have_attribute("aria-pressed", "true")
        page.get_by_role("button", name="Tổng quan", exact=True).click()
        page.get_by_role("button", name="Lead mới toàn kỳ", exact=False).click()
        expect(page.get_by_role("row").filter(has_text="Lead tổng quan 1")).to_have_count(1)
        expect(page.get_by_role("row").filter(has_text="Lead tổng quan 2")).to_have_count(1)
        expect(page.get_by_role("row").filter(has_text="Lead tổng quan 3")).to_have_count(0)
        page.get_by_role("button", name="Mẫu lộ trình", exact=True).click()
        rows = page.get_by_role("row").filter(has=page.get_by_role("button", name="Xem", exact=True))
        expect(rows.first).to_be_visible()
        for row in rows.all():
            count = int(row.get_by_role("cell").nth(3).inner_text())
            row.get_by_role("button", name="Xem", exact=True).click()
            expect(page.locator("#modal-body .list-items > div")).to_have_count(count)
            page.locator("#modal-close").click()
        browser.close()
    api.check("Chromium: period, today's queue, Lead drill-down, and number of template steps match visible details")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", action="store_true", help="Also verify the real local browser")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="dkhlx-dashboard-") as folder, server(Path(folder)):
        run(Path(folder))
        if args.browser:
            browser_run()
