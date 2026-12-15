"""Independent Advisor regression for BUG-000006/16/17/29/30 on isolated localhost."""
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import windows_acceptance as qa

api = qa.api


def check_routes():
    admin = api.Client()
    admin.login("admin")
    advisor_name = "qa_student_routes"
    admin.post("/admin/users", {"username": advisor_name, "displayName": "QA Tư vấn",
                              "role": "Advisor", "password": api.PASS})
    admin.put("/pricing/service", {"service": "A1", "defaultQuote": 1000000, "baseCost": 650000})
    advisor = api.Client()
    advisor.login(advisor_name)
    assert not advisor.get("/enrollments")["rows"]
    assert advisor.get("/conversations") == []
    lead = advisor.post("/leads", {"name": "QA Student Routes", "phone": "0900031358",
                                  "service": "A1", "source": "QA"})
    template = next(item["id"] for item in advisor.get("/templates") if item["active"] and item["service"] == "A1")
    with sync_playwright() as pw:
        chromium = os.environ.get("DKHLX_TEST_BROWSER")
        browser = pw.chromium.launch(**({"executable_path": chromium, "args": ["--no-sandbox"]}
                                        if chromium else {"channel": "msedge"}))
        page = browser.new_page(viewport={"width": 1100, "height": 800})
        page.goto(api.BASE + "/Login")
        page.get_by_label("Tên đăng nhập").fill(advisor_name)
        page.get_by_label("Mật khẩu").fill(api.PASS)
        page.get_by_role("button", name="Đăng nhập", exact=True).click()
        page.goto(api.BASE + "/#/hoc-vien")
        search = page.get_by_role("textbox", name="Tìm học viên hoặc mã hồ sơ")
        expect(search).to_be_visible()
        expect(search).to_have_value("")
        search.fill("QA Student Routes")
        page.get_by_role("button", name="Tìm", exact=True).click()
        expect(page.get_by_role("button", name="QA Student Routes", exact=True)).to_be_visible()
        print("PASS BUG-000006 browser: empty initial Học viên 360 search and typed results", flush=True)

        page.goto(api.BASE + "/#/students")
        expect(page.get_by_role("heading", name="Danh sách học viên")).to_be_visible()
        page.goto(api.BASE + "/#/inbox")
        expect(page.get_by_role("heading", name="Hội thoại", exact=True)).to_be_visible()
        expect(page.get_by_text("Chưa có hội thoại phù hợp.", exact=True)).to_be_visible()
        print("PASS BUG-000016/17 browser and API: no historical 502 reproduced on local Advisor routes", flush=True)

        page.goto(api.BASE + "/#/leads/" + str(lead["id"]))
        page.get_by_role("button", name="Ghi danh", exact=True).click()
        dialog = page.get_by_role("dialog")
        expect(dialog.get_by_text("Ghi danh ở trạng thái Chờ xử lý.", exact=False)).to_be_visible()
        expect(dialog.get_by_text("Tài chính → + Giao dịch", exact=False)).to_be_visible()
        browser.close()

    enrollment = advisor.post("/enrollments", {"leadId": lead["id"], "templateId": template,
                                                "useGeneralPrice": True, "expectedGeneralQuote": 1000000})["id"]
    saved = advisor.get(f"/enrollments/{enrollment}")
    assert saved["status"] == "Pending" and saved["courseId"] is None
    assert any(d["required"] and not d["complete"] for d in saved["documents"])
    assert admin.get(f"/finance/{enrollment}")["payments"] == []
    advisor.get(f"/finance/{enrollment}", expected=403)
    print("PASS BUG-000029: form explains pending/checklist/deposit workflow without bypassing finance", flush=True)

    advisor.get(f"/contacts/{lead['contactId']}", expected=403)
    advisor.put(f"/contacts/{lead['contactId']}", {"area": "QA unit"}, expected=403)
    assert advisor.get(f"/leads/{lead['id']}")["status"] == "Converted"
    print("PASS BUG-000030 permissions unchanged: own converted lead readable, personal record edit requires Admin", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-student-routes-") as directory, patch.dict(
        os.environ, {"V3__Enabled": "true", "V3__Modules__Recruitment": "true"}
    ), qa.server(Path(directory)):
        check_routes()
