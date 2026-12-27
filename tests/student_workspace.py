"""Synthetic student workspace smoke. Never run against actual records.
Usage: DKHLX_QA_PASSWORD=... python tests/student_workspace.py http://127.0.0.1:PORT [--browser]
Requires empty disposable V3 Recruitment/Finance DB and root Host.unified integration for browser.
"""
import sys, os
import urllib.parse
from uuid import uuid4
import smoke_api as api

api.BASE = sys.argv[1]
pwd = os.environ["DKHLX_QA_PASSWORD"]
a = api.Client(); a.login("admin", pwd)
assert not a.get("/enrollments")["rows"]
a.post("/admin/users", {"username":"qa_student_advisor", "displayName":"QA advisor", "role":"Advisor", "password":pwd})
a.post("/admin/users", {"username":"qa_student_finance", "displayName":"QA finance", "role":"Finance", "password":pwd})
advisor_id = next(x["id"] for x in a.get("/admin/users") if x["userName"] == "qa_student_advisor")
templates = {x["service"]:x["id"] for x in a.get("/templates") if x["active"]}
cid = a.post("/contacts", {"name":"Đặng Văn QA Workspace", "phone":"0900123456"})["id"]
first = a.post("/enrollments", {"contactId":cid, "templateId":templates["A1"], "tuitionAgreed":1000000, "referralAgreed":0})["id"]
second = a.post("/enrollments", {"contactId":cid, "templateId":templates["B tự động"], "ownerId":advisor_id, "tuitionAgreed":2000000, "referralAgreed":0})["id"]
assert first != second
a.post("/finance/payments", {"enrollmentId":first,"kind":"TuitionReceipt","recipient":"DKHLX","method":"Cash",
    "amount":1000000,"reference":"QA","paidAt":api.NOW,"operationId":str(uuid4())})
for term in ["Dang Van QA Workspace","0900123456","+84 900 123 456","84900123456","HV-"+str(second).zfill(6)]:
    page = a.get("/v3/student-workspace?" + urllib.parse.urlencode({"q":term}))
    assert page["total"] == 1 and page["rows"][0]["id"] == cid and page["rows"][0]["enrollments"] == 2, (term,page)
assert a.get("/v3/student-workspace?sort=progress")["total"] == 1
assert a.get("/v3/student-workspace?status=Pending")["enrollmentTotal"] == 2
assert a.get("/v3/student-workspace?service=A1")["enrollmentTotal"] == 1
profile = a.get("/v3/student-workspace/"+str(cid))
assert {r["id"] for r in profile["enrollments"]} == {first,second}
assert profile["money"] == {"agreed":3000000,"net":1000000,"outstanding":2000000,"overpaid":0}, profile["money"]
print("PASS person dedup, exact phone/name variants, IDs, filter counts, progress sort, sums")
assert a.get("/enrollments/"+str(first))["contact"]["id"] == cid
assert a.get("/v3/students/"+str(cid))["enrollmentTotal"] == 2
advisor = api.Client(); advisor.login("qa_student_advisor",pwd)
assert advisor.get("/v3/student-workspace")["enrollmentTotal"] == 1
scoped = advisor.get("/v3/student-workspace/"+str(cid))
assert [r["id"] for r in scoped["enrollments"]] == [second] and scoped["money"] is None
advisor.get("/enrollments/"+str(first),expected=404)
fin = api.Client(); fin.login("qa_student_finance",pwd)
assert fin.get("/v3/student-workspace")["rows"][0]["name"] is None
assert fin.get("/v3/student-workspace/"+str(cid))["name"] is None
assert fin.get("/v3/student-workspace/"+str(cid))["phone"] is None
api.Client().get("/v3/student-workspace",expected=401)
print("PASS advisor scope and finance-only masking, legacy routes intact")
if "--browser" in sys.argv:
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(**({"executable_path":os.environ["DKHLX_TEST_BROWSER"],"args":["--no-sandbox"]} if os.getenv("DKHLX_TEST_BROWSER") else {}))
        p = browser.new_page(viewport={"width":1440,"height":900})
        p.goto(api.BASE+"/Login?ui=react")
        p.locator("#username").fill("admin"); p.locator("#password").fill(pwd)
        p.locator("button[type=submit]").click()
        p.goto(api.BASE+"/?ui=react#/students/"+str(first))
        expect(p.get_by_role("button", name="Dịch vụ & học tập", exact=True)).to_be_visible(timeout=15000)
        expect(p.locator(".tr-enrollment-cards button[aria-pressed=true]")).to_contain_text("HV-"+str(first).zfill(6))
        p.get_by_role("button", name="Hồ sơ giấy tờ",exact=True).click()
        expect(p.get_by_role("heading",name="Checklist hồ sơ",exact=True)).to_be_visible()
        p.get_by_role("button", name="Tiền", exact=True).click()
        expect(p.get_by_role("heading",name="Học phí",exact=True)).to_be_visible()
        p.goto(api.BASE+"/?ui=react#/hoc-vien/"+str(cid))
        expect(p.locator(".tr-enrollment-cards button[aria-pressed=true]")).to_contain_text("HV-"+str(second).zfill(6))
        p.get_by_role("button",name="Lịch sử",exact=True).click()
        expect(p.get_by_role("heading",name="Lịch sử tương tác",exact=True)).to_be_visible()
        browser.close()
    print("PASS existing enrollment/contact links, distinct services, four tabs")
