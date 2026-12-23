"""G3 browser regression through the opt-in shell; no external URLs or persistent data."""
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4
from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server

def run():
    a = api.Client()
    a.login("admin")
    a.put("/pricing/service", {"service":"A1", "defaultQuote":1000000, "baseCost":600000})
    a.put("/pricing/service", {"service":"Cấp đổi GPLX", "defaultQuote":1200000, "baseCost":625000})
    a.put("/pricing/service", {"service":"Cấp mất GPLX", "defaultQuote":1650000, "baseCost":725000})
    partner = a.post("/partners", dict(name="QA Đào tạo", active=True))["id"]
    course = a.post("/courses", dict(name="QA A1", service="A1", capacity=1, partnerId=partner, startAt=api.NOW, active=True))["id"]
    times = datetime.now(timezone.utc)
    a.post("/sessions", dict(courseId=course, title="QA Thực hành", format="Practice",
        startAt=(times-timedelta(minutes=5)).isoformat(),endAt=(times+timedelta(minutes=30)).isoformat()))
    t = {x["service"]:x["id"] for x in a.get("/templates") if x["active"]}
    lead = a.post("/leads",dict(name="QA Học viên",service="A1",phone="0900523400",source="QA"))
    eid = a.post("/enrollments",dict(leadId=lead["id"],templateId=t["A1"],partnerId=partner,
        courseId=course,tuitionAgreed=1000000,referralAgreed=0))["id"]
    contact = lead["contactId"]
    exam = a.post("/exam-rounds",dict(title="QA Đợt thi",service="A1",startsAt=(times+timedelta(days=2)).isoformat()))["id"]
    for who,extra in (("Advisor",{}),("Coordinator",{}),("Student",{"contactId":contact}),("Partner",{"partnerId":partner}),("Finance",{})):
        a.post("/admin/users",dict(username="qa_"+who.lower(),displayName=who,role=who,password=api.PASS,**extra))

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        p = browser.new_page(viewport={"width":1440,"height":930}, locale="vi-VN")
        errors=[]
        writes=[]
        p.set_default_timeout(5500)
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.on("console",lambda m:errors.append(m.text[:90]) if "Security Policy" in m.text else None)
        p.on("request",lambda r:writes.append((urlsplit(r.url).path, bool(r.headers.get("x-csrf-token")))) if r.method in ("POST","PUT") and "/api/" in r.url else None)
        def sign(page, name="admin"):
            page.goto(api.BASE+"/Login")
            page.locator("#username").fill(name)
            page.locator("#password").fill(api.PASS)
            page.get_by_role("button",name="Đăng nhập",exact=True).click()
            expect(page.locator("#profile")).not_to_be_empty()
        def go(path):
            p.goto(api.BASE+"/?ui=react#/"+path)
            p.reload()
            expect(p.locator("[data-react-route='"+path.split("/")[0]+"'] .dk-training").first).to_be_visible()
        root=p.locator("#content")
        def b(s):
            return root.get_by_role("button",name=s,exact=True).first
        def control(name):
            return root.locator(".tr-edit [name="+name+"]")
        def width():
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), p.url
        sign(p)
        try:
            for route, phrase in [("calendar","Tải lịch ICS"),("hoc-vien","QA Học viên"),("students","QA Học viên"),("courses","QA Thực hành"),
                ("instructors","Thêm giáo viên"),("exams","QA Đợt thi"),("sat-hach","Đợt sát hạch"),
                ("partners","QA Đào tạo"),("mau-ho-so","Công bố phiên bản"),("lo-trinh","Lộ trình phiên bản"),("templates","Phiên bản mới")]:
                go(route)
                expect(root).to_contain_text(phrase)
                width()
                p.set_viewport_size({"width":390,"height":844})
                width()
                p.set_viewport_size({"width":1440,"height":930})
                if route=="calendar":
                    assert root.locator("a[href='/api/calendar/export.ics']").count()==1
                    assert a.get("/calendar/export.ics", raw=True).find(b"BEGIN:VCALENDAR")>=0
                if route=="courses":
                    root.locator("select").first.select_option("week")
                    expect(root).to_contain_text("QA Thực hành")
                    b("Sau").click()
                    expect(root).not_to_contain_text("QA Thực hành")
                    b("Về hiện tại").click()
                    root.locator("select").first.select_option("month")
                    expect(root).to_contain_text("QA Thực hành")
                if route=="templates":
                    b("Xem").click()
                    expect(root.locator("ol li").first).to_be_visible()
            assert not writes, writes
            api.check("All 11 G3 routes render with server data at 1440/390, week & month navigable; ICS readable, no mutation on view")
            go("instructors")
            b("+ Thêm giáo viên").click()
            control("name").fill("QA Giáo viên")
            p.locator("#bug-report-open").click()
            expect(p.locator("#bug-report-dialog")).to_be_visible()
            p.locator("#bug-report-close").click()
            expect(control("name")).to_have_value("QA Giáo viên")
            b("Lưu").dblclick()
            expect(root).to_contain_text("QA Giáo viên")
            assert writes.count(("/api/instructors",True))==1
            api.check("Report dialog preserves a draft; double click creates one authenticated instructor")
            go("students")
            root.get_by_role("searchbox").fill("Học viên")
            b("Tìm").click()
            b("QA Học viên").click()
            expect(root).to_contain_text("HV-000001")
            expect(root).to_contain_text("Chờ xử lý")
            b("Chỉnh sửa").click()
            assert control("courseId").input_value()==""
            control("courseId").select_option(str(course))
            b("Lưu").click()
            expect(root.locator(".tr-error")).to_be_visible()
            assert a.get(f"/enrollments/{eid}")["courseId"] is None
            b("Đóng").click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            api.confirm_documents(a,eid)
            a.post("/finance/payments", dict(enrollmentId=eid, kind="TuitionReceipt", recipient="DKHLX",
                amount=1000000, method="Cash", paidAt=times.isoformat(), operationId=str(uuid4())))
            go(f"students/{eid}")
            b("Chỉnh sửa").click()
            control("courseId").select_option(str(course))
            control("status").select_option("Active")
            b("Lưu").click()
            expect(root.locator(".tr-edit")).to_have_count(0)
            expect(root).to_contain_text("Đang học")
            assert a.get(f"/enrollments/{eid}")["courseId"]==course
            api.check("Direct enrollment link and Pending non-reservation; document gate enforced and active seat assigned")
            b("Cập nhật").click()
            control("status").select_option("InProgress")
            control("notes").fill("QA G3")
            b("Lưu").click()
            expect(root.locator(".tr-edit")).to_have_count(0)
            expect(root).to_contain_text("QA G3")
            assert a.get(f"/enrollments/{eid}")["steps"][0]["notes"]=="QA G3"
            b("Chỉnh sửa").click()
            control("handoverStatus").select_option("Sent")
            control("handoverEvidence").fill("QA thiếu đồng ý")
            b("Lưu").click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            expect(root.locator(".tr-error")).to_contain_text("căn cứ chia sẻ dữ liệu")
            assert a.get(f"/enrollments/{eid}")["handoverStatus"]=="NotSent"
            b("Đóng").click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            api.check("Versioned step update and refused handover with missing consent")
            go("courses")
            b("Điểm danh").click()
            expect(root).to_contain_text("QA Học viên")
            b("Mở mã QR điểm danh").click()
            b("Tạo mã").click()
            expect(root.locator("canvas")).to_be_visible()
            b("Đóng").click()
            b("Ghi điểm danh").click()
            control("minutes").fill("2")
            b("Lưu").click()
            expect(root.locator(".tr-edit")).to_have_count(0)
            expect(root).to_contain_text("Có mặt")
            assert a.get(f"/enrollments/{eid}/training")["attendance"][0]["minutes"]==2
            api.check("Local QR generated only on command; attendance confirmed on server")
            go(f"exams/{exam}")
            b("+ Đăng ký thí sinh").click()
            control("enrollmentId").fill(str(eid))
            control("feeAgreed").fill("200000")
            b("Lưu").click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            expect(root.locator(".tr-error")).to_contain_text("Phí thi lại")
            control("feeAgreed").fill("0")
            b("Lưu").click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            expect(root.locator(".tr-edit")).to_have_count(0)
            expect(root).to_contain_text("Đã đăng ký")
            b("Ghi kết quả").click()
            control("result").select_option("Withdrawn")
            b("Lưu").click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            expect(root.locator(".tr-edit")).to_have_count(0)
            expect(root).to_contain_text("Hủy đăng ký")
            api.check("Exam detail link; first attempt fee blocked; zero-fee registration and withdrawal")
            go(f"hoc-vien/{contact}")
            b("Lịch sử tương tác").click()
            expect(root).to_contain_text("Nguồn tương tác")
            b("Ghi danh và nhu cầu").click()
            b("Xem hồ sơ").click()
            expect(root).to_contain_text("Giấy tờ")
            b("Tiến độ").click()
            expect(root).to_contain_text("Điều kiện pháp lý")
            b("Sát hạch").click()
            expect(root).to_contain_text("Hủy đăng ký")
            b("Học phí").click()
            expect(root).to_contain_text("1.000.000")
            api.check("Student 360 timeline, documents, progress, exam and ledger tabs")
            p.set_viewport_size({"width":390,"height":844})
            go("students")
            b("+ Thêm học viên").click()
            control("name").fill("QA Mất bằng")
            control("phone").fill("0900523401")
            b("Tiếp tục").click()
            control("templateId").select_option(str(t["Cấp mất GPLX"]))
            control("licenseClass").select_option("B")
            control("medical").select_option("Self")
            expect(control("quotedPrice")).to_have_value("1650000")
            control("manualQuote").check()
            control("quotedPrice").fill("1600000")
            expect(root).to_contain_text("1.600.000")
            control("manualQuote").uncheck()
            expect(control("quotedPrice")).to_have_value("1650000")
            expect(root).to_contain_text("1.650.000")
            width()
            b("Ghi danh").click()
            expect(root).to_contain_text("HV-000002")
            assert a.get("/finance/2")["adjustedTotal"]==1650000
            assert a.get("/finance/2")["deal"]["medicalFee"]==0
            width()
            api.check("390 px new learner, distinct lost tariff, self-exam has no charge; no receipt")
            assert all(csrf for _,csrf in writes)
            assert not [path for path,_ in writes if path.startswith(("/api/finance/","/api/notices","/api/calendar/"))]
            assert not errors, errors
            api.check("All UI mutations sent CSRF, no payment/notification/Google requests and no page/CSP errors")
            for who in ["advisor","coordinator","finance","partner","student"]:
                q=browser.new_page(viewport={"width":390,"height":844},locale="vi-VN")
                sign(q,"qa_"+who)
                q.goto(api.BASE+"/?ui=react#/hoc-vien")
                expect(q.locator(".dk-training")).to_be_visible()
                expect(q.locator(".dk-training")).not_to_contain_text("Đang tải…")
                assert not q.locator(".dk-training [role=alert]").count()
                if who in ["finance","partner","student"]:
                    assert not q.get_by_role("button",name="+ Thêm học viên").count()
                if who in ["advisor","partner"]:
                    assert not q.locator(".dk-training").get_by_text("QA Học viên",exact=True).count()
                if who=="advisor":
                    q.goto(api.BASE+f"/?ui=react#/students/{eid}")
                    expect(q.locator(".dk-training [role=alert]")).to_be_visible()
                    assert q.request.get(api.BASE+f"/api/enrollments/{eid}").status==404
                if who=="finance":
                    expect(q.locator(".dk-training")).to_contain_text("Hồ sơ "+str(contact))
                if who=="student":
                    q.goto(api.BASE+f"/?ui=react#/hoc-vien/{contact}")
                    expect(q.locator(".dk-training")).to_contain_text("QA Học viên")
                    assert not q.get_by_role("button",name="Lịch sử tương tác").count()
                q.close()
            api.check("Other five roles open 360 without granting hidden actions; out-of-scope Advisor blocked by API")
        except Exception:
            print("UI context:", p.url.split("#")[-1],root.inner_text()[:800],errors[:3])
            raise
        finally:
            browser.close()

if __name__=="__main__":
    flags={"V3__Enabled":"true","Live__Mode":"Disabled",**{f"V3__Modules__{x}":"true" for x in ["Recruitment","Operations","Documents","Finance","Exams","Reporting"]}}
    with patch.dict(os.environ,flags), TemporaryDirectory(prefix="g3-local-") as root, server(Path(root)):
        run()
