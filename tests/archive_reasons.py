"""Use only a disposable localhost database to exercise archive guard parity and open-only UI guidance."""
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
from windows_acceptance import api, server


def run(folder):
    admin, advisor = api.Client(), api.Client()
    admin.login("admin")
    staff = admin.post("/admin/users", {"username": "archive_advisor", "password": api.PASS,
                       "displayName": "QA Advisor", "role": "Advisor"})["id"]
    advisor.login("archive_advisor")
    template = next(t["id"] for t in admin.get("/templates") if t["service"] == "A1" and t["active"])

    def lead(n):
        return advisor.post("/leads", {"name": f"QA Archive {n}", "phone": f"090045600{n}", "service": "A1", "source": "QA"})

    def enroll(lead_ref, direct=False):
        link = {"contactId": lead_ref["contactId"]} if direct else {"leadId": lead_ref["id"]}
        return admin.post("/enrollments", {"templateId": template, "ownerId": staff, "tuitionAgreed": 1000000, **link})["id"]

    synced = lead(1)["id"]
    converted = lead(2)
    linked_id = enroll(converted)
    paid_id = enroll(lead(3), direct=True)
    draft_id = enroll(lead(4), direct=True)
    admin.post("/finance/payments", {"enrollmentId": paid_id, "kind": "TuitionReceipt", "recipient": "DKHLX",
        "method": "Cash", "amount": 1000000, "reference": "QA-ARCHIVE", "operationId": str(uuid4()),
        "paidAt": datetime.now(timezone.utc).isoformat()})

    def job(name):
        return admin.post("/activities", {"title": name, "kind": "Other"})["id"]
    closed, generated, replaced, successor = [job(label) for label in
        ("QA đóng", "QA hệ thống", "QA đã thay", "QA thay thế")]
    with sqlite3.connect(folder / "data" / "dkhlx.db") as sql:
        sql.execute("UPDATE Leads SET ExternalId='qa-synced' WHERE Id=?", (synced,))
        sql.execute("UPDATE Activities SET Done=1 WHERE Id=?", (closed,))
        sql.execute("UPDATE Activities SET SourceKey='qa-automatic' WHERE Id=?", (generated,))
        sql.execute("UPDATE Activities SET PreviousActivityId=? WHERE Id=?", (replaced, successor))

    def denied(scope, row, expected):
        block = row["archiveBlock"]
        assert row["canArchive"] is False and block["code"] == expected, row
        rejection = admin.post(f'/record-archive/{scope}/{row["id"]}', {"version": row["version"], "reason": "QA only"}, expected=400)
        assert rejection["error"] == block["message"], (rejection, block)

    denied("Lead", admin.get(f"/leads/{synced}"), "LeadSynced")
    denied("Lead", admin.get(f"/leads/{converted['id']}"), "LeadEnrolled")
    assert advisor.get(f"/leads/{synced}")["archiveBlock"] is None
    denied("Enrollment", admin.get(f"/enrollments/{linked_id}"), "EnrollmentFromLead")
    paid = admin.get(f"/enrollments/{paid_id}")
    assert paid["status"] == "Pending"
    denied("Enrollment", paid, "EnrollmentLedger")
    draft = admin.get(f"/enrollments/{draft_id}")
    assert draft["canArchive"] and draft["archiveBlock"] is None
    jobs = {r["id"]: r for r in admin.get("/activities")}
    for jid, code in [(closed, "WorkClosed"), (generated, "WorkGenerated"), (replaced, "WorkReplaced")]:
        denied("Activity", jobs[jid], code)
    assert jobs[successor]["canArchive"]
    api.check("Same specific reason on GET and POST for sync, enrolled lead, paid Pending enrollment and manual-work protections")

    if os.getenv("DKHLX_TEST_BROWSER"):
        from playwright.sync_api import expect, sync_playwright
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ["DKHLX_TEST_BROWSER"], args=["--no-sandbox"])
            p = browser.new_page(viewport={"width": 390, "height": 850})
            p.goto(api.BASE + f"/Login?ui=react#/students/{paid_id}")
            p.locator("#username").fill("admin")
            p.locator("#password").fill(api.PASS)
            p.get_by_role("button", name="Đăng nhập", exact=True).click()
            expect(p.get_by_text(paid["archiveBlock"]["message"], exact=False)).to_be_visible()
            expect(p.get_by_role("button", name="Xóa (có thể khôi phục)", exact=True)).to_have_count(0)
            p.get_by_role("button", name="Mở chỉnh sửa trạng thái để hủy").click()
            expect(p.get_by_label("Trạng thái")).to_have_value("Pending")
            assert admin.get(f"/enrollments/{paid_id}")["version"] == paid["version"]
            p.goto(api.BASE + f"/?ui=react#/leads/{synced}")
            p.get_by_role("button", name="Mở trạng thái Không tiếp tục").click()
            expect(p.get_by_label("Trạng thái")).to_have_value("Lost")
            assert admin.get(f"/leads/{synced}")["status"] != "Lost"
            p.goto(api.BASE + f"/?ui=razor#/students/{paid_id}")
            expect(p.get_by_text(paid["archiveBlock"]["message"], exact=False)).to_be_visible()
            p.get_by_role("button", name="Mở chỉnh sửa trạng thái để hủy").click()
            expect(p.locator("dialog").get_by_label("Trạng thái")).to_have_value("Pending")
            p.goto(api.BASE + "/?ui=react#/tasks")
            card = p.locator("article").filter(has=p.get_by_role("heading", name="QA hệ thống", exact=True))
            expect(card.get_by_text(jobs[generated]["archiveBlock"]["message"], exact=False)).to_be_visible()
            browser.close()
        api.check("React and classic show exact reasons; existing edit forms open without archiving or changing statuses")


if __name__ == "__main__":
    with patch.dict(os.environ, {"Live__Mode": "Sandbox", "OfficeAutomation__Enabled": "false",
                                 "EulerAlerts__Manage": "false", "EulerWebhook__AutoConnect": "false"}), TemporaryDirectory() as root:
        with server(Path(root)):
            run(Path(root))
