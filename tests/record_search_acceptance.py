"""Search and reset regressions for disposable SQLite only (BUG-000012/31/33)."""
import argparse
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode

from windows_acceptance import api, server


def search(client, endpoint, query, **kwargs):
    return client.get(f"/{endpoint}?" + urlencode({"q": query, **kwargs}))


def fixture():
    admin = api.Client()
    admin.login("admin")
    adviser = admin.post("/admin/users", {"username": "qa_search", "password": api.PASS,
        "displayName": "QA tra cứu", "role": "Advisor"})["id"]
    def lead(name, phone, owner=None, source="Website"):
        return admin.post("/leads", {"name":name, "phone":phone, "ownerId":owner,
            "service":"A1", "source":source})
    visible = lead("QA Đinh Nguyễn", "0900000129", adviser)
    hidden = lead("QA Đinh Nguyễn khác", "0900000139")
    newest = lead("QA tên khác", "0900000149", adviser, "Zalo")
    detail = admin.get(f"/leads/{newest['id']}")
    admin.put(f"/leads/{newest['id']}", {"status":"Consulting","service":"A1","source":"Zalo",
        "version":detail["version"]})
    return visible, hidden


def check_api(visible, hidden):
    adviser = api.Client()
    adviser.login("qa_search")
    assert search(adviser, "leads", "DINH NGUYEN", size=1)["total"] == 1
    assert search(adviser, "leads", "ĐINH NGUYỄN")["rows"][0]["id"] == visible["id"]
    assert search(adviser, "leads", "+84 900-000-129")["rows"][0]["id"] == visible["id"]
    assert search(adviser, "leads", "0900000139")["total"] == 0
    assert search(adviser, "leads", "A1", size=1)["total"] == 2
    assert search(adviser, "search", "dinh nguyen")["leads"][0]["id"] == visible["id"]
    for phrase in ["0900000129", "+84 900.000.129", "#"+str(visible["id"])]:
        # /search requires at least two characters; the hash-prefixed case has both.
        rows = search(adviser, "search", phrase)["leads"]
        assert [x["id"] for x in rows] == [visible["id"]], (phrase, rows)
        assert not any("phone" in row for row in rows)
    assert not search(adviser, "search", "0900000139")["leads"]
    assert not search(adviser, "search", "#"+str(hidden["id"]))["leads"]
    assert not search(adviser, "search", "00129")["leads"], "global phone must match an entire number"
    assert search(adviser, "leads", "dinh nguyen", status="Consulting")["total"] == 0
    api.Client().get("/search?q=0900000129", expected=401)
    print("PASS: Vietnamese case, accent, Đ, decomposed names; scoped phone, ID, pagination and status.")


def check_browser():
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        try:
            page = browser.new_page()
            page.goto(api.BASE+"/Login")
            page.get_by_label("Tên đăng nhập").fill("qa_search")
            page.get_by_label("Mật khẩu").fill(api.PASS)
            page.get_by_role("button", name="Đăng nhập", exact=True).click()
            expect(page.get_by_role("button",name="Đăng xuất",exact=True)).to_be_visible()
            page.goto(api.BASE+"/#/leads")
            page.get_by_role("button", name="Bộ lọc", exact=True).click()
            dlg=page.get_by_role("dialog")
            dlg.get_by_label("Nguồn",exact=True).fill("Website")
            dlg.get_by_role("button",name="Áp dụng",exact=True).click()
            status=page.locator(".toolbar select").filter(has=page.locator("option[value=New]"))
            status.select_option("New")
            expect(page.get_by_role("button",name="QA Đinh Nguyễn",exact=True)).to_be_visible()
            expect(page.get_by_role("button",name="QA tên khác",exact=True)).to_have_count(0)
            page.get_by_role("button",name="Xóa bộ lọc",exact=True).click()
            expect(status).to_have_value("")
            expect(page.get_by_role("button",name="QA tên khác",exact=True)).to_be_visible()
        finally:
            browser.close()
    print("PASS: real browser clears both source and Lead status.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", action="store_true")
    with TemporaryDirectory(prefix="dkhlx-record-search-") as folder, server(Path(folder)):
        check_api(*fixture())
        if parser.parse_args().browser:
            check_browser()
