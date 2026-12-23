"""Isolated Release host. Build frontend first; no production URL, post-LIVE or real accounts."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server


def fixtures():
    admin = api.Client()
    admin.login("admin")
    def new_user(name, role, **extra):
        return admin.post("/admin/users", dict(username=name, displayName=name,
            password=api.PASS, role=role, **extra))["id"]
    aid = new_user("advisor_a", "Advisor")
    bid = new_user("advisor_b", "Advisor")
    new_user("finance", "Finance")
    new_user("coordinator", "Coordinator")
    partner = admin.post("/partners", dict(name="QA Partner", active=True))["id"]
    new_user("partner", "Partner", partnerId=partner)
    def add(n,owner):
        return admin.post("/leads", dict(name=f"Đào QA {n:02}", phone=f"09000521{n:02}",
            service="A1", source="Website", notes="Ghi chú cũ", ownerId=owner,referralSource="QA"))
    first=add(1,aid)
    new_user("student", "Student",contactId=first["contactId"])
    for i in range(2,34):
        add(i,aid)
    other=add(34,bid)
    template=next(x for x in admin.get("/templates") if x["service"]=="A1" and x["active"])
    converted=add(35,aid)
    admin.post("/enrollments", dict(leadId=converted["id"],templateId=template["id"],tuitionAgreed=0,referralAgreed=0))
    row=admin.get("/leads/1")
    admin.put("/leads/1",dict(status="Consulting",service="A1",source="Website",notes=row["notes"],
        version=row["version"],followUpAt="2026-02-03T16:35:22.024Z",referralSource="QA"))
    assert other["id"]==34 and converted["id"]==35 and first["id"]==1
    return admin


def sign_in(p, user, target="/Login"):
    p.goto(api.BASE+target)
    p.locator("#username").fill(user)
    p.locator("#password").fill(api.PASS)
    p.get_by_role("button",name="Đăng nhập",exact=True).click()
    expect(p.locator("#profile")).not_to_be_empty()


def deny_export(p):
    denied=p.request.post(api.BASE+"/api/reports/leads.csv",data={"reason":"QA"},
        headers={"X-CSRF-TOKEN":p.locator("#app").get_attribute("data-csrf")})
    assert denied.status==403


def run():
    admin=fixtures()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"),args=["--no-sandbox"])
        print("Chromium", browser.version)
        errors=[]
        def page():
            p=browser.new_page(viewport={"width":1440,"height":930},locale="vi-VN")
            p.set_default_timeout(7000)
            p.on("pageerror",lambda error: errors.append(str(error)))
            p.on("console",lambda msg:errors.append(msg.text[:100]) if "Security Policy" in msg.text else None)
            return p
        for role in ("student","partner","finance","coordinator"):
            p=page();loaded=[];p.on("request",lambda req:loaded.append(urlsplit(req.url).path))
            sign_in(p,role,"/?ui=react#/leads/1")
            expect(p.locator("#navigation button[aria-current]")).to_have_count(1)
            expect(p.locator("[data-view=leads],.dk-leads")).to_have_count(0)
            assert not any(path.startswith(("/lead-ui/","/api/leads")) for path in loaded)
            assert p.request.get(api.BASE+"/api/leads").status==403
            assert p.request.get(api.BASE+"/api/leads/1").status==403
            deny_export(p)
            p.close()
        api.check("Finance, Coordinator, Student, Partner: direct Lead route skipped, list, detail and CSV denied by host")
        exported=admin.post("/reports/leads.csv",{"reason":"QA"},raw=True)
        assert b'0900052134' in exported
        api.check("Admin CSV on synthetic fixture only")
        p=page();writes=[];responses=[];assets=[]
        def request(req):
            path=urlsplit(req.url).path
            if req.method=="PUT" and path.startswith("/api/leads/"):
                writes.append((path, bool(req.headers.get("x-csrf-token")),req.post_data_json))
            if path.startswith("/lead-ui/"):assets.append(path)
        p.on("request",request)
        p.on("response",lambda res:responses.append(res.status) if res.request.method=="PUT" else None)
        sign_in(p,"admin","/Login?ui=razor")
        p.goto(api.BASE+"/?ui=razor#/leads")
        expect(p.locator(".lead-table-view")).to_be_visible()
        assert not assets
        p.goto(api.BASE+"/?ui=react#/leads")
        expect(p.locator(".dk-name")).to_have_count(30)
        assert p.locator(".tabulator-row").first.get_attribute("data-id")=="35"
        assert not p.locator(".lead-table-view").count()
        api.check("Explicit Razor mode has no React assets; opted-in Admin sees a single Lead view")
        def button(name):
            return p.get_by_role("button",name=name,exact=True)
        def ids():
            return p.locator(".tabulator-row").evaluate_all("rows=>rows.map(r=>Number(r.dataset.id))")
        def assert_page(sort,number=1):
            expected=admin.get(f"/leads?page={number}&size=30&sort={sort}")
            expect(p.locator(".tabulator-row")).to_have_count(len(expected["rows"]))
            assert ids()==[r["id"] for r in expected["rows"]], (sort,number)
        assert_page("")
        for sort in ("oldest","score","name","followup",""):
            with p.expect_response(lambda r:"/api/leads?" in r.url):
                p.get_by_label("Sắp xếp toàn bộ").select_option(sort)
            assert_page(sort)
            button("Sau").click();assert_page(sort,2)
            button("Trước").click();assert_page(sort)
        api.check("All 5 orders match actual server IDs across pages 1 and 2, including tie breaks")
        p.locator(".dk-sort").first.click()
        expect(p.get_by_label("Sắp xếp toàn bộ")).to_have_value("name")
        expect(p.locator(".dk-name").first).to_have_text("Đào QA 01")
        p.locator(".dk-columns summary").click()
        p.locator(".dk-columns").get_by_label("Điện thoại",exact=True).uncheck()
        button("Đưa lên: Nhu cầu").click()
        expect(p.locator(".tabulator-col[tabulator-field=phone]")).to_have_count(0)
        expect(p.locator(".tabulator-col").nth(1)).to_have_attribute("tabulator-field","service")
        p.get_by_label("Hiển thị gọn").check()
        p.locator(".dk-columns summary").press("Escape")
        p.reload()
        expect(p.locator(".dk-compact .dk-name")).to_have_count(30)
        expect(p.locator(".tabulator-col[tabulator-field=phone]")).to_have_count(0)
        p.locator(".dk-columns summary").click();button("Khôi phục cột mặc định").click()
        expect(p.locator(".tabulator-col[tabulator-field=phone]")).to_have_count(1)
        p.locator(".dk-columns summary").click()
        api.check("Header sort, hide/reorder, compact, Escape, refresh persistence and restore defaults")
        p.locator(".dk-filters").get_by_role("combobox",name="Trạng thái",exact=True).select_option("Consulting")
        expect(p.locator(".dk-name")).to_have_count(1)
        p.locator(".dk-filters").get_by_role("combobox",name="Điện thoại",exact=True).select_option("no")
        expect(p.locator(".dk-empty")).to_be_visible()
        button("Xóa bộ lọc").click()
        expect(p.locator(".dk-name")).to_have_count(30)
        api.check("Server status + phone filter and reset")
        search=p.get_by_role("searchbox")
        search.fill("QA-UNMATCHED");search.press("Enter")
        expect(p.locator(".dk-empty")).to_be_visible()
        search.fill("dao qa 01");button("Tìm").click()
        expect(p.locator(".dk-name")).to_have_count(1)
        p.locator(".dk-name").press("Enter")
        expect(p.locator(".dk-notes")).to_have_text("Ghi chú cũ")
        assert p.url.endswith("#/leads/1")
        p.go_back();expect(search).to_have_value("dao qa 01")
        expect(p.locator(".dk-name")).to_have_count(1)
        p.go_forward();expect(p.locator(".dk-notes")).to_be_visible()
        button("← Danh sách").click()
        p.locator(".tabulator-cell[tabulator-field=phone]").first.dblclick()
        expect(p.locator(".dk-notes")).to_be_visible()
        api.check("Empty, accent-insensitive search, Enter, Back/Forward with filters and row double-click")
        draft=p.locator(".dk-leads textarea")
        draft.fill("Nội dung riêng QA")
        p.locator("#navigation [data-view=tasks]").click()
        p.locator('#business-confirmation-cancel').click()
        expect(draft).to_have_value("Nội dung riêng QA")
        p.go_back()
        p.locator('#business-confirmation-cancel').click()
        expect(draft).to_have_value("Nội dung riêng QA")
        assert p.url.endswith("#/leads/1")
        p.locator("#bug-report-open").click()
        expect(p.locator("#bug-report-dialog")).to_be_visible()
        p.locator("#bug-report-close").click()
        expect(draft).to_have_value("Nội dung riêng QA")
        assert all(term not in p.evaluate("JSON.stringify([localStorage,sessionStorage])")
                   for term in ["Nội dung riêng QA","dao qa 01","0900052101"])
        draft.press("Escape")
        p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
        expect(draft).to_have_value("");assert not writes
        api.check("Draft survives cancelled menu/Back and report dialog; no private storage or writes after discard")
        prev=admin.get("/leads/1")
        draft.fill("Hẹn thứ Hai")
        button("Lưu ghi chú").evaluate("b=>{b.click();b.click()}")
        expect(p.locator(".dk-confirm")).to_contain_text("Đã lưu ghi chú")
        assert len(writes)==1 and writes[0][1] and writes[0][2]["version"]==prev["version"]
        saved=admin.get("/leads/1")
        assert saved["notes"]=="Ghi chú cũ\nHẹn thứ Hai" and saved["version"]!=prev["version"]
        assert all(prev[k]==saved[k] for k in prev if k not in ("notes","version"))
        api.check("One CSRF PUT on double-submit. All non-note fields incl timestamps and assignments unchanged")
        draft.fill("Giữ bản nháp")
        admin.put("/leads/1",{**writes[0][2],"version":saved["version"],"notes":"Đã đổi từ máy khác"})
        button("Lưu ghi chú").click()
        expect(p.locator(".dk-leads [role=alert]")).to_contain_text("đã thay đổi")
        expect(draft).to_have_value("Giữ bản nháp");expect(button("Lưu ghi chú")).to_be_disabled()
        assert responses[-1]==409
        button("Tải bản mới để đối chiếu").click()
        expect(p.locator(".dk-notes")).to_have_text("Đã đổi từ máy khác")
        expect(draft).to_have_value("Giữ bản nháp")
        button("Lưu ghi chú").click()
        expect(draft).to_have_value("")
        assert admin.get("/leads/1")["notes"]=="Đã đổi từ máy khác\nGiữ bản nháp"
        api.check("Real concurrent update → 409, manual comparison and append on current version")
        for code in (429,503):
            prior=len(writes);draft.fill("Mạng lỗi")
            p.route("**/api/leads/1",lambda route:route.fulfill(status=code),times=1)
            button("Lưu ghi chú").click()
            expect(p.locator(".dk-leads [role=alert]")).to_be_visible()
            expect(button("Lưu ghi chú")).to_be_disabled()
            expect(draft).to_have_value("Mạng lỗi")
            button("Tải bản mới để đối chiếu").click()
            expect(button("Lưu ghi chú")).to_be_enabled()
            assert len(writes)==prior+1
        api.check("INJECTED 429 and 503, draft retained; blocked re-submit until reread")
        def lost_response(route):
            assert route.fetch().ok
            route.abort()
        p.route("**/api/leads/1",lost_response,times=1)
        button("Lưu ghi chú").click()
        expect(p.locator(".dk-leads [role=alert]")).to_be_visible()
        button("Tải bản mới để đối chiếu").click()
        expect(draft).to_have_value("")
        assert admin.get("/leads/1")["notes"].count("Mạng lỗi")==1
        api.check("INJECTED connection loss after real commit, read-back prevented duplicate append")
        p.goto(api.BASE+"/?ui=react#/leads/35")
        expect(p.locator(".dk-leads")).to_contain_text("Lead đã ghi danh")
        expect(draft).to_have_count(0)
        expect(button("Về giao diện cũ")).to_have_count(0)
        p.goto(api.BASE+"/?ui=razor#/leads/35")
        expect(p.locator("#content p.notice-box").filter(has_text="Ghi chú cũ")).to_be_visible()
        assert p.url.endswith("?ui=razor#/leads/35")
        p.reload();expect(p.locator("#content p.notice-box").filter(has_text="Ghi chú cũ")).to_be_visible()
        api.check("Converted record is read-only, Razor detail rollback keeps the same hash and survives refresh")
        p.close()
        p=page();p.set_viewport_size({"width":390,"height":844})
        sign_in(p,"advisor_a","/#/leads/1")
        expect(p.locator(".dk-notes")).to_be_visible()
        assert p.url.endswith("/#/leads/1")
        p.locator(".dk-leads textarea").fill("Ghi chú tư vấn viên")
        button("Lưu ghi chú").click()
        expect(p.locator(".dk-confirm")).to_contain_text("Đã lưu ghi chú")
        assert admin.get("/leads/1")["notes"].endswith("Ghi chú tư vấn viên")
        p.reload()
        expect(p.locator(".dk-notes")).to_contain_text("Ghi chú tư vấn viên")
        api.check("Advisor A updates assigned Lead on mobile, confirmed after refresh")
        button("← Danh sách").click()
        expect(p.locator(".dk-cards article")).to_have_count(30)
        assert "0900052133" not in p.locator(".dk-cards").inner_text()
        assert p.evaluate("document.documentElement.scrollWidth<=390")
        p.locator(".dk-name").first.click()
        expect(p.locator(".dk-notes")).to_be_visible()
        assert p.evaluate("document.documentElement.scrollWidth<=390")
        p.goto(api.BASE+"/?ui=react#/leads/34")
        expect(p.locator(".dk-leads [role=alert]")).to_contain_text("không có quyền")
        deny_export(p)
        assert "Đào QA 34" not in p.locator("#content").inner_text()
        api.check("Advisor deep link through login, mobile cards, masking, 390px width and cross-scope 404")
        p.route("**/api/leads/1",lambda route:route.fulfill(status=403),times=1)
        p.goto(api.BASE+"/?ui=react#/leads/1")
        expect(p.locator(".dk-leads [role=alert]")).to_contain_text("không có quyền")
        assert "Đào QA 01" not in p.locator("#content").inner_text()
        p.context.clear_cookies()
        button("Tải bản mới để đối chiếu").click()
        expect(p.locator("#username")).to_be_visible()
        assert p.url.endswith("#/leads/1")
        p.locator("#username").fill("advisor_b")
        p.locator("#password").fill(api.PASS)
        p.get_by_role("button",name="Đăng nhập",exact=True).click()
        expect(p.locator(".dk-leads [role=alert]")).to_contain_text("không có quyền")
        deny_export(p)
        api.check("INJECTED 403 then actual expired cookie → 401 → login; Advisor B cannot see Advisor A's detail")
        # Changing only the hash uses the existing loaded module; exercise a fresh shell.
        p.goto(api.BASE+"/?ui=razor#/leads")
        expect(p.locator(".lead-table-view")).to_be_visible()
        p.route("**/lead-ui/manifest.json",lambda route:route.fulfill(status=503))
        p.goto(api.BASE+"/#/leads")
        expect(p.locator(".lead-table-view")).to_be_visible()
        assert p.url.endswith("?ui=razor#/leads")
        api.check("INJECTED missing manifest rolls back to native list")
        assert not errors,errors
        api.check("No Chromium page exceptions or CSP violations during pilot and rollback")
        browser.close()


if __name__=="__main__":
    with TemporaryDirectory(prefix="dkhlx-react-") as folder,server(Path(folder)):
        run()
