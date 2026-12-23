"""G5 React finance. Isolated loopback Release host, synthetic data only, no real payments."""
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch
from uuid import uuid4

from playwright.sync_api import sync_playwright, expect
from windows_acceptance import api, server

NOW = datetime.now(timezone.utc)
VN = NOW.astimezone(timezone(timedelta(hours=7))).date()
TODAY = VN.isoformat()
TOMORROW = (VN + timedelta(days=1)).isoformat()


def seed(service="A1", *, include_exam=True):
    a = api.Client()
    a.login("admin")
    def user(role, **kw):
        return a.post("/admin/users", dict(username="g5" + role, displayName="QA " + role,
                                            password=api.PASS, role=role, **kw))["id"]
    advisor = user("Advisor")
    user("Finance")
    user("Coordinator")
    partner = a.post("/partners", dict(name="QA Đối tác", active=True))["id"]
    user("Partner", partnerId=partner)
    lead = a.post("/leads", dict(name="QA Hà", phone="0900045210", service=service, source="WEB", ownerId=advisor))
    user("Student", contactId=lead["contactId"])
    a.put("/pricing/service", dict(service=service, baseCost=450000, defaultQuote=1000000))
    template = next(x["id"] for x in a.get("/templates") if x["service"] == service and x["active"])
    deal = dict(procedure="Standard", medical="Self", revenueBasis="Service", useGeneralPrice=True,
                expectedGeneralQuote=1000000)
    enrollment = a.post("/enrollments", dict(leadId=lead["id"], partnerId=partner, templateId=template,
                        operationId=str(uuid4()), deal=deal, referralAgreed=150000))["id"]
    if include_exam:
        course = a.post("/courses", dict(name="QA Lớp " + service, service=service, partnerId=partner, capacity=5,
                                          startAt=NOW.isoformat(), active=True))["id"]
        row = api.confirm_documents(a, enrollment)
        a.put(f"/enrollments/{enrollment}", dict(version=row["version"], status="Active", handoverStatus="NotSent",
                                                  courseId=course, partnerId=partner))
        exam = dict(title="QA Lượt đầu", service=service, partnerId=partner, location="QA",
                    startsAt=(NOW+timedelta(days=1)).isoformat())
        first = a.post("/exam-rounds", exam)["id"]
        a.post(f"/exam-rounds/{first}/attempts", dict(enrollmentId=enrollment, feeAgreed=0))
        a.put(f"/exam-rounds/{first}", dict(exam, version=a.get("/exam-rounds")[0]["version"],
                                            startsAt=(NOW-timedelta(minutes=1)).isoformat()))
        attempt = a.get(f"/exam-rounds/{first}/attempts")[0]
        a.put("/exam-attempts/"+str(attempt["id"]), dict(result="Failed", version=attempt["version"]))
        retry = a.post("/exam-rounds", dict(exam, title="QA Thi lại"))["id"]
        a.post(f"/exam-rounds/{retry}/attempts", dict(enrollmentId=enrollment, feeAgreed=150000))

    # Existing local sandbox adapter only. No outward connections or employee accounts.
    channel = a.post("/live/channels", dict(channelExternalId="qa-finance", username="qa_finance", displayName="QA kênh"))["id"]
    a.put(f"/live/channels/{channel}", dict(enabled=True))
    adapter = a.post("/integrations/clients", dict(channelId=channel, name="QA", scopes=["live.events.write"], days=1))
    api.Client().post("/intake/live/sessions", dict(externalRoomId="qa-room", startedAt=NOW.isoformat()),
                      headers={"Authorization":"Bearer "+adapter["token"],"X-Request-Time":str(int(time.time()))})
    return a, enrollment, partner


def run():
    admin, enrollment, partner = seed("B tự động")
    path = "/finance/" + str(enrollment)
    def ledger():
        return admin.get(path)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"))
        print("Chrome", browser.version)
        errors = []
        def login(username, start="finance", width=1366):
            p = browser.new_page(viewport={"width": width, "height": 840}, locale="vi-VN")
            p.set_default_timeout(10000)
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.on("console", lambda m: errors.append(m.text[:100]) if "Security Policy" in m.text else None)
            p.goto(api.BASE+"/Login?ui=react#/"+start)
            p.locator("#username").fill(username)
            p.locator("#password").fill(api.PASS)
            p.get_by_role("button", name="Đăng nhập", exact=True).click()
            expect(p.locator("#profile")).not_to_be_empty()
            return p
        p = login("admin")
        writes = []
        p.on("request", lambda r: writes.append((r.url, r.post_data_json, bool(r.headers.get("x-csrf-token"))))
             if r.method in ("PUT","POST") and "/api/" in r.url else None)
        def btn(title, scope=None):
            return (scope or p).get_by_role("button", name=title, exact=True)
        d = p.locator("dialog.g5-modal[open]")
        def field(name):
            return d.locator('[name="'+name+'"]')
        def shown(text):
            expect(p.locator(".g5")).to_contain_text(text)
        def go(route, text):
            p.goto(api.BASE+"/?ui=react#/"+route)
            shown(text)
        def confirm():
            if btn("Kiểm tra giao dịch", d).count():
                btn("Kiểm tra giao dịch", d).click()
                btn("Ghi vào sổ", d).click()
            elif btn("Kiểm tra thỏa thuận", d).count():
                btn("Kiểm tra thỏa thuận", d).click()
                btn("Lưu thỏa thuận", d).click()
            else:
                btn("Xác nhận", d).click()
                btn("Xác nhận", p.locator(".dk-confirm-dialog")).click()
            expect(d).to_have_count(0)
        def fit():
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            if d.count():
                assert d.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        def amount(kind, value, reference, exam=False, destination="DKHLX"):
            btn("Thu / hoàn" if exam else "+ Giao dịch").click()
            field("kind").select_option(kind)
            field("recipient").select_option(destination)
            field("method").select_option("Bank")
            field("paidAt").fill(TODAY+"T00:01")
            field("amount").fill(str(value))
            field("reference").fill(reference)

        shown("QA Hà")
        shown("1.000.000 ₫")
        fit()
        p.locator('.g5 [name="q"]').fill("QA-UNAPPLIED")
        btn("Đặt lại").click()
        expect(p.locator('.g5 [name="q"]')).to_have_value("")
        p.locator('.g5 [name="sort"]').select_option("debt")
        btn("Áp dụng").click()
        p.locator('.g5 table[aria-label="Học phí và đối soát"] tbody tr').first.locator('td').nth(1).dblclick()
        shown("Tự khám")
        expect(p).to_have_url(api.BASE+"/?ui=react#"+path)
        assert not writes
        api.check("Admin React list, API-wide ordering, drill-down, integer VND, no writes on navigation")
        p.set_viewport_size({"width":390, "height":844})
        fit()
        btn("Đặt kế hoạch đóng tiền").click()
        field("amount").first.fill("600000")
        field("dueOn").first.fill(TODAY)
        btn("+ Thêm đợt").click()
        expect(field("amount").nth(1)).to_have_value("400000")
        field("dueOn").nth(1).fill(TODAY)
        btn("Xác nhận", d).click()
        expect(d).to_contain_text("tăng dần")
        assert not writes
        field("dueOn").nth(1).fill(TOMORROW)
        fit()
        confirm()
        shown("2/2")
        assert len(ledger()["installments"]) == 2
        api.check("Mobile installment plan rejects duplicate dates and reads back the split")
        amount("TuitionReceipt", 650000, "QA-THU")
        fit()
        btn("Báo lỗi", d).click()
        expect(p.locator("#bug-report-dialog")).to_be_visible()
        p.locator("#bug-report-close").click()
        expect(field("reference")).to_have_value("QA-THU")
        field("amount").fill("6.5e5")
        btn("Kiểm tra giao dịch", d).click()
        assert len(writes) == 1
        field("amount").fill("650000")
        btn("Kiểm tra giao dịch", d).click()
        btn("Quay lại", d).click()
        assert len(writes)==1 and not ledger()["payments"]
        api.check("Nested bug form preserves draft; non-integer notation and cancelled confirmation send nothing")
        def lose(route):
            response=route.fetch()
            assert response.status==200
            route.abort()
        p.route("**/api/finance/payments",lose,times=1)
        btn("Kiểm tra giao dịch",d).click()
        btn("Ghi vào sổ",d).evaluate("b=>{b.click();b.click()}")
        expect(d).to_contain_text("Cùng chứng từ")
        assert len(writes)==2 and len(ledger()["payments"])==1
        btn("Gửi lại cùng mã").click()
        btn("Gửi lại đúng giao dịch",d).click()
        shown("Không tạo thêm giao dịch")
        shown("350.000 ₫")
        assert len(writes)==3 and writes[1]==writes[2] and writes[2][2]
        assert len(ledger()["payments"])==1
        assert [r["remaining"] for r in ledger()["installments"]]==[0,350000]
        api.check("Lost response after real local commit, double-click sends once, explicit replay same GUID returns one receipt")
        btn("Biên nhận").click()
        expect(d).to_contain_text("DKHLX-00000001")
        assert "Giá vốn" not in d.inner_text()
        p.emulate_media(media="print")
        expect(p.locator(".g5")).not_to_be_visible()
        expect(d.locator("article")).to_be_visible()
        p.emulate_media(media="screen")
        btn("Đóng",d).click()
        api.check("Receipt print excludes underlying page and internal costs")
        for kind,number,reference,exam,who in [
            ("TuitionRefund",50000,"QA-HOAN",False,"DKHLX"),("TuitionReceipt",100000,"QA-DT",False,"Partner"),
            ("ReferralReceipt",100000,"QA-GT",False,"DKHLX"),("ReferralRefund",20000,"QA-GT-H",False,"DKHLX"),
            ("ExamReceipt",70000,"QA-THI",True,"DKHLX"),("ExamRefund",30000,"QA-THI-H",True,"DKHLX")]:
            amount(kind,number,reference,exam,who)
            confirm()
            shown(reference)
        assert len(ledger()["payments"])==7 and ledger()["examFees"][0]["paid"]==40000
        t=admin.get("/finance")["totals"]
        assert (t["tuitionPaid"],t["referralPaid"],t["tuitionRemaining"])==(700000,80000,300000)
        api.check("All six receipt/refund kinds, both recipients and installment balances match source")
        amount("TuitionRefund",100001,"QA-BLOCK",False,"Partner")
        btn("Kiểm tra giao dịch",d).click()
        btn("Ghi vào sổ",d).click()
        expect(d).to_contain_text("Không thể hoàn vượt")
        btn("Hủy",d).click()
        btn("Bỏ bản nháp",d).click()
        assert len(ledger()["payments"])==7
        api.check("Over-refund is refused on the selected recipient only")
        btn("Thỏa thuận phí").click()
        field("medical").select_option("Center")
        field("medicalCost").fill("100000")
        expect(field("reasonRef")).to_have_count(0)
        confirm()
        shown("1.200.000 ₫")
        shown("Lịch cũ khác")
        assert ledger()["adjustedTotal"]==1200000
        btn("Thỏa thuận phí").click()
        field("medical").select_option("Self")
        expect(field("medicalCost")).to_have_count(0)
        expect(field("reasonRef")).to_have_count(0)
        confirm()
        shown("Tự khám")
        assert ledger()["adjustedTotal"]==1000000 and ledger()["deal"]["medicalCost"]==0
        api.check("Locked V3 change appends difference, suppresses stale plan, self exam charges exactly zero")
        go("finance","QA Hà")
        btn("Xuất sổ giao dịch CSV").click()
        field("reason").fill("QA G5")
        with p.expect_download() as down:
            confirm()
        assert "QA-THU" in down.value.path().read_text("utf-8-sig")
        assert writes[-1][1]["from"] is None and writes[-1][1]["to"] is None
        api.check("Cash ledger export on existing permission, blank dates sent as null")
        # A1 is a separate price record from the main B installment fixture.
        admin.put("/pricing/service",dict(service="A1",baseCost=450000,defaultQuote=1000000))
        go("pricing","Thiết lập giá dịch vụ")
        btn("Thiết lập giá dịch vụ").click()
        field("service").select_option("A1")
        field("defaultQuote").fill("1100000")
        admin.put("/pricing/service",dict(service="A1",baseCost=450000,defaultQuote=1010000))
        btn("Xác nhận",d).click()
        btn("Xác nhận", p.locator(".dk-confirm-dialog")).click()
        expect(d).to_contain_text("đã thay đổi")
        expect(field("defaultQuote")).to_have_value("1100000")
        btn("Đóng và tải lại",d).click()
        btn("Xác nhận", p.locator(".dk-confirm-dialog")).click()
        shown("1.010.000 ₫")
        btn("Thiết lập giá dịch vụ").click()
        field("service").select_option("A1")
        field("defaultQuote").fill("1100000")
        confirm()
        shown("1.100.000 ₫")
        btn("Thiết lập giá CTV").click()
        field("quote").fill("1110000")
        confirm()
        shown("1.110.000 ₫")
        assert ledger()["adjustedTotal"]==1000000
        api.check("Real 409 preserves price draft; updated general and CTV prices do not reprice existing enrollment")
        go("reconciliation","720.000 ₫")
        p.get_by_label("Biến động ròng Ngân hàng").fill("720000")
        shown("Lệch 0 ₫")
        fit()
        go("attribution","QA-THU")
        shown("QA Advisor")
        go("funnel","700.000 ₫")
        shown("120.000 ₫")
        go("live-finance","qa-room")
        btn("Nhập chi phí").click()
        field("amount").fill("35000")
        confirm()
        shown("-35.000 ₫")
        assert admin.get("/reports/live-finance")["rows"][0]["cost"] == 35000
        api.check("Reconciliation net by recipient, attribution ledger, funnel, sandbox LIVE session cost")
        for status in (200,503):
            before=len(writes)
            p.route("**/api/reports/live-finance/*",lambda route:route.fulfill(
                status=status,content_type="text/html",body="<html>QA proxy</html>"),times=1)
            btn("Nhập chi phí").click()
            field("amount").fill("60000")
            btn("Xác nhận",d).click()
            btn("Xác nhận", p.locator(".dk-confirm-dialog")).click()
            expect(d).to_contain_text("Chưa xác nhận được kết quả")
            expect(btn("Gửi lại cùng mã",d)).to_have_count(0)
            expect(btn("Xác nhận",d)).to_have_count(0)
            btn("Đóng và tải lại",d).click()
            btn("Xác nhận", p.locator(".dk-confirm-dialog")).click()
            shown("-35.000 ₫")
            assert len(writes)==before+1
        api.check("Non-idempotent command blocked after simulated HTML 200 and 503; no blind retries")
        go("bao-cao","Thu học phí")
        shown("650.000 ₫")
        p.locator('.g5 [name="courseId"]').fill("0")
        assert not p.locator('.g5 [name="courseId"]').evaluate("el=>el.checkValidity()")
        btn("Đặt lại", p.locator('.g5 form').filter(has=p.locator('[name="courseId"]'))).click()
        expect(p.locator('.g5 [name="courseId"]')).to_have_value("")
        btn("Xuất CSV").click()
        field("reasonRef").fill("QA:EXPORT-01")
        with p.expect_download() as down:
            confirm()
        assert "WEB" in down.value.path().read_text("utf-8-sig")
        api.check("Monthly cohort totals, payment buckets and scope-matched CSV")
        go("gia-doi-soat","Công bố bảng giá")
        btn("Công bố bảng giá").click()
        field("serviceCode").select_option(index=1)
        field("tuition").fill("1200000")
        field("termsRef").fill("QA:PRICE-01")
        confirm()
        shown("QA:PRICE-01")
        btn("Kỳ đối soát").click()
        btn("Tạo kỳ đối soát").click()
        field("partnerId").select_option(str(partner))
        field("to").fill(TOMORROW)
        confirm()
        btn("Thêm nguồn").click()
        field("paymentId").fill(str(next(r["id"] for r in ledger()["payments"] if r["reference"]=="QA-DT")))
        confirm()
        btn("Xem giao dịch").click()
        expect(d).to_contain_text("100.000 ₫")
        btn("Đóng",d).click()
        for step in ("Đối soát","Chốt kỳ"):
            btn(step,p.locator(".g5-panel")).click()
            confirm()
        shown("Đã chốt")
        expect(btn("Thêm nguồn")).to_have_count(0)
        assert admin.get("/v3/finance/settlements")["rows"][0]["state"]=="Closed"
        assert all(w[2] for w in writes)
        api.check("Publish V3 price, open settlement, link payment, review and close with CSRF and version checks")
        go("finance","QA Hà")
        expect(btn("Về giao diện cũ")).to_have_count(0)
        p.goto(p.url.replace("?ui=react", "?ui=razor", 1))
        expect(p.locator(".g5")).to_have_count(0)
        expect(p.locator("#content")).to_contain_text("QA Hà")
        p.close()
        api.check("Return to Razor keeps the selected route")
        for role in ("Advisor","Coordinator","Partner","Student","Finance"):
            page=login("g5"+role,"finance/"+str(enrollment),390)
            if role=="Finance":
                expect(page.locator(".g5")).to_contain_text("QA-THU")
            else:
                expect(page.locator(".g5")).to_have_count(0)
                assert page.request.get(api.BASE+"/api"+path).status==403
                csrf=page.locator("#app").get_attribute("data-csrf")
                for endpoint in ["/finance/payments.csv","/finance/payments","/pricing/service"]:
                    method="PUT" if endpoint.startswith("/pricing") else "POST"
                    response=page.request.fetch(api.BASE+"/api"+endpoint,method=method,data={},
                                                 headers={"X-CSRF-TOKEN":csrf})
                    assert response.status==403
                if role in ("Advisor","Coordinator"):
                    page.goto(api.BASE+"/?ui=react#/pricing")
                    expect(page.locator(".g5")).to_contain_text("1.100.000 ₫")
                    assert "Giá gốc" not in page.locator(".g5").inner_text()
            page.close()
        assert not errors, errors
        api.check("Six roles including portal users, denied finance write/export, public quote has no costs; no CSP or JS errors")
        browser.close()


if __name__=="__main__":
    flags={"V3__Enabled":"true","V3__Modules__Finance":"true","V3__Modules__Reporting":"true",
           "V3__Modules__Recruitment":"true","Live__Mode":"Sandbox","Live__OwnerUsername":"admin",
           "EulerAlerts__Manage":"false","EulerWebhook__AutoConnect":"false","OfficeAutomation__Enabled":"false"}
    with patch.dict(os.environ,flags),TemporaryDirectory(prefix="dkhlx-g5-") as root,server(Path(root)):
        run()
