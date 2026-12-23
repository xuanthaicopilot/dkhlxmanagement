"""Regression suite for G6. Requires a Release build with the React modules.
The only server this suite opens is the fresh synthetic localhost fixture.
"""
import os
from datetime import datetime, timezone, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from uuid import uuid4
from playwright.sync_api import expect, sync_playwright
from windows_acceptance import server, api
from react_leads import sign_in


def seed():
    a=api.Client()
    a.login("admin")
    now=datetime.now(timezone.utc)
    l=a.post("/leads",dict(name="QA Cổng G6",phone="0900000105",source="QA",service="A1",
                            consent=True,consentChannel="Website",consentAt=now.isoformat(),
                            consentEvidence="Synthetic G6"))
    partner=a.post("/partners",dict(name="QA G6",active=True))["id"]
    course=a.post("/courses",dict(name="QA Lớp G6",partnerId=partner,service="A1",capacity=2,
                                   startAt=now.isoformat(),active=True))["id"]
    sid=a.post("/sessions",dict(courseId=course,title="QA Lịch học",format="Theory",
                                 startAt=(now-timedelta(minutes=1)).isoformat(),
                                 endAt=(now+timedelta(minutes=40)).isoformat()))["id"]
    template=next(x for x in a.get("/templates") if x["service"]=="A1" and x["active"])
    en=a.post("/enrollments",dict(leadId=l["id"],courseId=course,templateId=template["id"],
                partnerId=partner,tuitionAgreed=900000,referralAgreed=142123))["id"]
    a.post("/finance/payments", dict(enrollmentId=en, kind="TuitionReceipt", recipient="DKHLX",
        method="Cash", amount=900000, paidAt=now.isoformat(), operationId=str(uuid4())))
    record=api.confirm_documents(a,en)
    a.put(f"/enrollments/{en}",dict(courseId=course,partnerId=partner,status="Active",
          handoverStatus="Sent",handoverEvidence="QA G6",version=record["version"]))
    def account(name,role,**extra):
        return a.post("/admin/users",dict(username=name,displayName=name,role=role,password=api.PASS,**extra))["id"]
    account("g6_student","Student",contactId=l["contactId"])
    account("g6_partner","Partner",partnerId=partner)
    account("g6_advisor","Advisor")
    account("g6_peer","Partner",partnerId=a.post("/partners",dict(name="QA Other",active=True))["id"])
    return a,en,sid


def run():
    a,en,sid=seed()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"),args=["--no-sandbox"])
        errors=[]
        def new(user,path,width=390):
            p=browser.new_page(viewport=dict(width=width,height=850))
            p.set_default_timeout(6000)
            p.on("pageerror",lambda err:errors.append(type(err).__name__))
            p.on("console",lambda msg:errors.append("CSP") if "Content Security Policy" in msg.text else None)
            sign_in(p,user,"/?ui=react#/"+path)
            return p

        def ready(p,key):
            node=p.locator('[data-react-route="'+key+'"] .g6')
            if not node.is_visible():
                node.wait_for(state="visible")
            assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
            return node

        def btn(where,title):
            return where.get_by_role("button",name=title,exact=True)

        def go(p,target):
            p.goto(api.BASE+"/?ui=react#/"+target)
            return ready(p,target.split("/")[0])

        # Enter through an unauthenticated QR link; never echo the nonce in logs or screenshots.
        qr=a.post(f"/sessions/{sid}/attendance-code")["token"]
        try:
            student=new("g6_student","check-in/"+qr)
            q=ready(student,"check-in")
            expect(btn(q,"Xác nhận có mặt")).to_be_visible()
            assert qr not in student.evaluate('JSON.stringify([sessionStorage,localStorage])')
            assert qr not in q.inner_text()
            assert not a.get(f"/enrollments/{en}/training")["attendance"]
            btn(q,"Xác nhận có mặt").click()
            expect(q.get_by_role("status")).to_contain_text("Đã nhận")
            assert qr not in student.url
            assert len(a.get(f"/enrollments/{en}/training")["attendance"])==1
            btn(q,"Về cổng thông tin").click()
            api.check("G6 QR login, no persisted nonce, confirmation only, one check-in")
        except Exception:
            raise AssertionError("Student QR entry or confirmation failed") from None
        portal=ready(student,"portal")
        btn(portal,"Xem chi tiết").click()
        expect(portal).to_contain_text("900.000")
        expect(portal).to_contain_text("QA Lịch học")
        expect(portal).not_to_contain_text("142.123")
        assert student.evaluate("document.documentElement.scrollWidth<=innerWidth")
        api.check("Student sees own training and tuition only, mobile 390")
        peer=new("g6_peer","portal/"+str(en))
        expect(ready(peer,"portal").get_by_role("alert")).to_contain_text("quyền")
        expect(ready(peer,"portal")).not_to_contain_text("QA Cổng G6")
        api.check("Partner from another unit cannot read deep-linked enrollment")
        partner=new("g6_partner","portal/"+str(en))
        part=ready(partner,"portal")
        expect(part).to_contain_text("QA Cổng G6")
        expect(part).not_to_contain_text("Học phí")
        expect(part).not_to_contain_text("900.000")
        btn(part,"Tiếp nhận").click()
        partner.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        btn(part,"Cập nhật").first.click()
        part.locator('[name="status"]').select_option("InProgress")
        btn(part,"Lưu").click()
        expect(part).to_contain_text("Đã cập nhật công đoạn.")
        assert a.get(f"/enrollments/{en}")["steps"][0]["status"]=="InProgress"
        api.check("Partner handover and step update with version, no tuition")
        guide=go(student,"guide")
        expect(guide).to_contain_text("Bắt đầu")
        guide.get_by_role("searchbox").fill("Tài khoản quản trị viên không tồn tại")
        expect(guide).to_contain_text("Không tìm thấy")
        guide.get_by_role("searchbox").fill("bat dau")
        btn(guide,"Bắt đầu, lọc và sắp xếp").click()
        expect(guide).to_contain_text("Mở menu")
        expect(guide).not_to_contain_text("Cấp quyền ứng dụng")
        api.check("Role-filtered guidance and Vietnamese search")
        admin=new('admin','users',1280)
        users=ready(admin,"users")
        account=users.get_by_role("row").filter(has_text="g6_advisor")
        expect(account).to_have_count(1)
        btn(account,"Chỉnh sửa").click()
        users.locator('[name="role"]').select_option("Coordinator")
        btn(users,"Lưu").click()
        admin.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(account).to_contain_text("Điều phối")
        btn(account,"Vô hiệu hóa").click()
        admin.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(btn(account,"Kích hoạt lại")).to_be_visible()
        btn(account,"Kích hoạt lại").click()
        admin.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(btn(account,"Vô hiệu hóa")).to_be_visible()
        assert next(x for x in a.get("/admin/users") if x["userName"]=="g6_advisor")["role"]=="Coordinator"
        api.check("Admin role change, disable, re-enable without rebinding the account")
        users.get_by_label("Lọc trong bảng Tài khoản").fill("dieu phoi")
        expect(account).to_contain_text("Điều phối")
        expect(users.get_by_role("row").filter(has_text="g6_student")).to_have_count(0)
        users.locator("summary").click()
        users.get_by_role("checkbox",name="Tên",exact=True).uncheck()
        expect(users.get_by_role("columnheader",name="Tên",exact=False)).to_have_count(0)
        btn(users,"Đưa Vai trò sang trái").click()
        users.get_by_label("Dòng thu gọn").check()
        assert "dieu phoi" not in admin.evaluate("JSON.stringify(localStorage)")
        admin.reload()
        users=ready(admin,"users")
        expect(users.locator("table.g6-compact")).to_be_visible()
        expect(users.get_by_role("columnheader",name="Tên",exact=False)).to_have_count(0)
        users.locator("summary").click()
        btn(users,"Đặt lại bảng").click()
        users.locator("summary").click()
        users.get_by_role("button",name="Tài khoản ↕").click()
        account.locator("td").first.dblclick()
        expect(users.locator('input[name="username"]')).to_have_value('g6_advisor')
        users.locator('input[name="displayName"]').fill("QA Nội dung nháp")
        original=next(x for x in a.get("/admin/users") if x["userName"]=="g6_advisor")
        a.put("/admin/users/"+original["id"],dict(displayName="QA Quản trị khác",role=original["role"],version=original["version"]))
        btn(users,"Lưu").click()
        expect(users.get_by_role("alert")).to_contain_text("đã thay đổi")
        expect(users.locator('input[name="displayName"]')).to_have_value("QA Nội dung nháp")
        btn(users,"Hủy").click()
        admin.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        api.check("Grid local sort, reorder, visibility, Vietnamese filtering, double-click and stale 409 keep draft")
        btn(users,"+ Tạo tài khoản").click()
        users.locator('input[name="username"]').fill("qa_new")
        users.locator('input[name="displayName"]').fill("QA Dữ liệu nháp")
        admin.locator("#bug-report-open").click()
        report=admin.locator("#bug-report-dialog")
        report.get_by_label("Tóm tắt lỗi").fill("QA Đổi quyền")
        report.get_by_label("Bạn đã thao tác").fill("Mở hồ sơ 12:10 ngày 16/12/26.")
        report.get_by_label("Bạn mong đợi").fill("Đúng quyền.")
        report.get_by_label("Thực tế").fill("Chưa đổi quyền #12.")
        btn(report,"Gửi báo lỗi").click()
        expect(report).to_contain_text("BUG-000001")
        btn(report,"Về công việc").click()
        expect(users.locator('[name="displayName"]')).to_have_value("QA Dữ liệu nháp")
        users.locator('[name="password"]').fill(api.PASS)
        btn(users,"Lưu").click()
        expect(users).to_contain_text("qa_new")
        api.check("Nested bug report retains account draft, timestamp and record reference, new account")
        tickets=go(admin,"bug-reports")
        btn(tickets,"BUG-000001").click()
        expect(tickets).to_contain_text("Người gửi")
        btn(tickets,"Cập nhật xử lý").click()
        tickets.locator('[name="status"]').select_option("Investigating")
        tickets.locator('[name="note"]').fill("QA Đang kiểm tra.")
        btn(tickets,"Lưu").click()
        expect(tickets).to_contain_text("QA Đang kiểm tra.")
        unrelated=go(student,"bug-reports/1")
        expect(unrelated.get_by_role("alert")).to_contain_text("quyền")
        expect(unrelated).not_to_contain_text("QA Đang kiểm tra.")
        api.check("Bug list, deep link, reporter, triage + history; student denied peer's report")
        student_tickets=go(student,"bug-reports")
        btn(student_tickets,"+ Gửi báo lỗi").click()
        dialog=student.locator("#bug-report-dialog")
        for key,value in dict(title="QA Học viên",steps="Mở cổng",expected="Thấy hồ sơ",actual="Không thấy").items():
            dialog.locator('[name="'+key+'"]').fill(value)
        btn(dialog,"Gửi báo lỗi").click()
        expect(dialog).to_contain_text("BUG-000002")
        btn(dialog,"Về công việc").click()
        btn(student_tickets,"BUG-000002").click()
        expect(student_tickets).to_contain_text("Thấy hồ sơ")
        expect(student_tickets).not_to_contain_text("Xử lý nội bộ")
        api.check("Student can report and see receipt without staff-only fields")
        admin.set_viewport_size(dict(width=390,height=850))
        imported=go(admin,"import")
        data='name,phone,source,service,notes\r\n"QA, CSV",0900000380,Website,A1,"QA ""Dữ liệu"""'
        def upload(txt):
            imported.locator('[type="file"]').set_input_files(dict(name="qa.csv",mimeType="text/csv",buffer=txt.encode("utf-8-sig")))
        upload(data)
        btn(imported,"Xem trước (không ghi)").click()
        expect(imported).to_contain_text("1 hợp lệ")
        assert a.get("/leads")["total"]==1
        upload(data.replace("0380","0105"))
        expect(btn(imported,"Xác nhận nhập")).to_be_disabled()
        btn(imported,"Xem trước (không ghi)").click()
        expect(imported).to_contain_text("1 lỗi")
        expect(btn(imported,"Xác nhận nhập")).to_be_disabled()
        upload(data)
        btn(imported,"Xem trước (không ghi)").click()
        btn(imported,"Xác nhận nhập").click()
        admin.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(imported).to_contain_text("Đã nhập 1 Lead.")
        assert a.get("/leads")["total"]==2
        api.check("UTF-8 CSV preview never writes, replacement clears approval, duplicate blocked, confirmed import")
        imported.locator('[name="reason"]').fill("QA xuất")
        with admin.expect_download() as dl:
            btn(imported,"Xuất CSV").click()
        assert dl.value.suggested_filename=="leads.csv"
        assert "QA, CSV" in dl.value.path().read_text(encoding="utf-8-sig")
        audit=go(admin,"audit")
        audit.locator('[name="action"]').select_option("ExportCsv")
        btn(audit,"Lọc nhật ký").click()
        expect(audit).to_contain_text("QA xuất")
        api.check("Scoped CSV download with reason visible in filtered audit")
        writes=[]
        admin.on("request",lambda r:writes.append(urlsplit(r.url).path) if r.method!="GET" else None)
        office=go(admin,"office-automation")
        expect(btn(office,"Tạo việc")).to_be_disabled()
        expect(office).to_contain_text("thủ công")
        integrations=go(admin,"integrations")
        expect(integrations).to_contain_text("Chế độ tiếp nhận")
        backups=go(admin,"backups")
        expect(backups).to_contain_text("Lịch tự động")
        btn(backups,"Làm mới").click()
        expect(backups).to_contain_text("Lịch tự động")
        assert not writes
        api.check("Opening office automation, integrations and backup status creates no write")
        office=go(admin,"office-automation")
        btn(office,"Chạy thử, không lưu").click()
        expect(office).to_contain_text("Chưa tạo việc")
        assert not a.get("/office-automation")["history"]["total"]
        api.check("Office automation dry run only")
        # Simulate failed delivery only on the loopback origin. No provider credentials or jobs.
        blocked=[]
        def lose(request):
            blocked.append(request.request.method)
            request.abort("failed")
        admin.route("**/api/admin/users/*/disable",lose)
        users=go(admin,"users")
        btn(account,"Vô hiệu hóa").click()
        admin.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(users.get_by_role("alert")).to_contain_text("Đối chiếu")
        expect(btn(account,"Vô hiệu hóa")).to_be_disabled()
        assert blocked==["POST"]
        api.check("Simulated lost response: one user mutation, no automatic retry")
        admin.unroute("**/api/admin/users/*/disable",lose)
        # Synthetic controls verify one-time visibility without touching any actual integration.
        token_marker="QA_ONLY_NOT_A_CREDENTIAL_G6"
        issues=[]
        def issue(req):
            payload=req.request.post_data_json
            assert payload["scopes"]==["integration.status.read"]
            assert payload["channelId"]==777 and payload["days"]==30
            issues.append(req.request.method)
            req.fulfill(status=200,json={"token":token_marker})
        admin.route("**/api/live/channels",lambda req:req.fulfill(status=200,json=[dict(id=777,displayName="QA Local")]))
        admin.route("**/api/integrations/clients",issue)
        integrations=go(admin,"integrations")
        btn(integrations,"Tạo ứng dụng").click()
        integrations.locator('[name="name"]').fill("QA Local")
        integrations.locator('[name="channelId"]').select_option("777")
        btn(integrations,"Tạo khóa").click()
        expect(integrations).to_contain_text("Chọn ít nhất một quyền")
        assert not issues
        integrations.get_by_label("Đọc trạng thái").check()
        btn(integrations,"Tạo khóa").click()
        admin.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(integrations).to_contain_text(token_marker)
        assert issues==["POST"]
        btn(integrations,"Đóng").click()
        expect(integrations).not_to_contain_text(token_marker)
        assert token_marker not in admin.evaluate('JSON.stringify([sessionStorage,localStorage])')
        api.check("Simulated integration issue: scope and channel required; no persistent token")
        assert not errors,errors
        browser.close()

if __name__=="__main__":
    with TemporaryDirectory(prefix="g6-synthetic-") as work, server(Path(work)):
        run()
