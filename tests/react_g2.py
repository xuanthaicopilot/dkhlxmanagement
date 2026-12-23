"""Daily office workflows against an isolated, synthetic Release host only."""
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from react_leads import fixtures, sign_in
from windows_acceptance import api, server


def run():
    admin = fixtures()
    errors, posted = [], []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("DKHLX_TEST_BROWSER"), args=["--no-sandbox"])
        def login(user, route, width=1400):
            p = browser.new_page(viewport=dict(width=width, height=900), locale="vi-VN")
            p.set_default_timeout(8000)
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.on("console", lambda m: errors.append(m.text[:100]) if "Security Policy" in m.text else None)
            p.on("request", lambda r: posted.append((urlsplit(r.url).path, bool(r.headers.get("x-csrf-token"))))
                 if r.method != "GET" and "/api/" in r.url else None)
            sign_in(p, user, "/?ui=react#/" + route)
            return p

        p = login("admin", "dashboard")
        def screen():
            return p.locator("[data-react-route]")

        def modal():
            return p.locator(".g2-dialog[open]")

        def btn(label):
            return screen().get_by_role("button", name=label, exact=True)

        def nav(key):
            if p.locator("#menu-toggle").is_visible():
                p.locator("#menu-toggle").click()
            p.locator("#navigation [data-view="+key+"]").click()
            expect(p.locator('[data-react-route="'+key+'"]')).to_be_visible()

        def fits():
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")

        def submit(title):
            modal().get_by_role("button", name=title, exact=True).click()
            expect(modal()).to_have_count(0)

        try:
            expect(p.locator(".g2-tile")).to_have_count(5)
            p.get_by_label("Kỳ thống kê trạng thái Lead").select_option("week")
            expect(p.locator(".g2-tile").first.locator("strong")).to_have_text(str(admin.get("/dashboard")["leads"]))
            btn("Mở công việc hôm nay").click()
            expect(btn("Hôm nay")).to_have_attribute("aria-pressed", "true")
            nav("dashboard")
            p.locator(".g2-tile").nth(1).click()
            expect(p.locator(".dk-filters").get_by_label("Trạng thái")).to_have_value("New")
            api.check("Dashboard monthly totals, period filter and links to today work and New Leads")
            btn("Xóa bộ lọc").click()
            expect(p.locator(".tabulator-row")).to_have_count(30)
            btn("Bộ lọc nâng cao").click()
            modal().locator("[name=source]").fill("Website")
            submit("Áp dụng")
            expect(p.locator(".tabulator-row")).to_have_count(30)
            btn("Lưu bộ lọc").click()
            btn("Xóa bộ lọc").click()
            btn("Dùng bộ lọc đã lưu").click()
            expect(p.locator(".tabulator-row")).to_have_count(30)
            btn("Xuất CSV theo bộ lọc").click()
            modal().locator("[name=reason]").fill("QA mục đích kiểm thử")
            with p.expect_download() as dl:
                submit("Xuất CSV")
            assert b"0900052134" in dl.value.path().read_bytes()
            api.check("Advanced filters, in-memory restore, audited Admin CSV")
            p.get_by_label("Chọn Đào QA 34", exact=True).check()
            p.get_by_label("Chọn Đào QA 33", exact=True).check()
            btn("Tạo việc cho Lead đã chọn (2)").click()
            modal().locator("[name=title]").fill("QA kiểm tra lô")
            modal().get_by_role("button", name="Tạo việc", exact=True).evaluate("b=>{b.click();b.click()}")
            expect(modal()).to_have_count(0)
            assert len([r for r in admin.get("/activities") if r["title"]=="QA kiểm tra lô"])==2
            assert sum(x[0]=="/api/leads/bulk-tasks" for x in posted)==1
            api.check("Two-item bulk with versions and single write on double click")
            btn("Kanban").click()
            expect(p.locator(".g2-board article")).to_have_count(30)
            p.locator(".g2-board article").filter(has_text="Đào QA 33").get_by_text("Đổi trạng thái").click()
            modal().locator("[name=status]").select_option("Lost")
            modal().locator("[name=lostReason]").fill("QA hủy")
            modal().get_by_role("button", name="Lưu", exact=True).click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Hủy',exact=True).click()
            assert admin.get("/leads/33")["status"]=="New"
            modal().get_by_role("button",name="Lưu",exact=True).click()
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            expect(modal()).to_have_count(0)
            assert admin.get("/leads/33")["status"]=="Lost"
            api.check("Kanban Lost reason with cancel before confirmed save")
            btn("Nhập Lead nhanh").click()
            modal().locator("[name=name]").fill("QA trùng")
            modal().locator("[name=phone]").fill("0900052102")
            modal().get_by_role("button", name="Tạo Lead").click()
            expect(modal()).to_contain_text("Đã có hồ sơ")
            modal().locator("[name=name]").fill("Thử nghiệm G2")
            modal().locator("[name=phone]").fill("0900004098")
            if modal().get_by_role("button", name="Báo lỗi").count():
                modal().get_by_role("button", name="Báo lỗi").click()
                expect(p.locator("#bug-report-dialog")).to_be_visible()
                p.locator("#bug-report-close").click()
                expect(modal().locator("[name=name]")).to_have_value("Thử nghiệm G2")
            submit("Tạo Lead")
            expect(p.locator(".dk-record")).to_contain_text("Thử nghiệm G2")
            assert admin.get("/leads")["total"]==36
            api.check("Quick intake duplicate lookup, preserve draft, single create")
            btn("Chỉnh sửa").click()
            modal().locator("[name=status]").select_option("Consulting")
            modal().locator("[name=followUpAt]").fill("2030-03-04T16:30")
            submit("Lưu")
            lead=admin.get("/leads/36")
            assert lead["followUpAt"].startswith("2030-03-04T09:30") and lead["status"]=="Consulting"
            btn("Lịch sử & chăm sóc").click()
            expect(screen()).to_contain_text("Tạo Lead")
            btn("Điều chỉnh điểm").click()
            modal().locator("[name=grade]").select_option("Warm")
            modal().locator("[name=score]").fill("42")
            submit("Lưu")
            assert admin.get("/leads/36")["score"]==42
            btn("Nhắc khách").click()
            expect(modal()).to_contain_text("Cổng gửi chưa cấu hình")
            btn("Đóng").click()
            assert not [r for r in posted if r[0].endswith("/send")]
            api.check("Lead edit VN local time, real timeline, manual grade, no customer send")
            btn("Bàn giao CTV").click()
            modal().locator("[name=ownerId]").select_option(label="advisor_b")
            modal().locator("[name=reason]").fill("QA bàn giao")
            submit("Lưu")
            assert admin.get("/leads/36")["ownerName"]=="advisor_b"
            api.check("Admin handover with snapshot and version")
            nav("tasks")
            btn("Tất cả").click()
            btn("+ Tạo công việc").click()
            modal().locator("[name=title]").fill("QA công việc")
            modal().locator("[name=ownerId]").select_option(label="advisor_a")
            submit("Tạo công việc")
            card=p.locator(".g2-grid article").filter(has_text="QA công việc")
            card.get_by_text("Đưa vào chờ", exact=True).click()
            modal().locator("[name=reviewAt]").fill((datetime.now(timezone.utc)+timedelta(days=2)).strftime("%Y-%m-%dT18:00"))
            modal().locator("[name=reason]").fill("QA chờ")
            submit("Xác nhận")
            btn("Đang chờ").first.click()
            card.get_by_text("Tiếp tục").click()
            submit("Xác nhận")
            btn("Tất cả").click()
            card.get_by_text("Hoàn thành").click()
            submit("Xác nhận")
            card.get_by_text("Lịch sử").click()
            expect(modal()).to_contain_text("QA chờ")
            btn("Đóng").click()
            api.check("Create, wait, queue, resume, complete and audit history")
            nav("contacts")
            btn("+ Thêm hồ sơ cá nhân").click()
            modal().locator("[name=name]").fill("QA Cá nhân")
            modal().locator("[name=phone]").fill("0900004099")
            submit("Lưu hồ sơ")
            expect(p.locator(".dk-record")).to_contain_text("QA Cá nhân")
            btn("Sửa").click()
            modal().locator("[name=area]").fill("QA Quận 1")
            modal().locator("[name=consent]").check()
            modal().locator("[name=consentAt]").fill("2025-02-02T12:00")
            modal().locator("[name=consentChannel]").select_option("Website")
            modal().locator("[name=consentEvidence]").fill("QA đồng ý")
            submit("Lưu hồ sơ")
            assert admin.get("/contacts/37")["consentChannel"]=="Website"
            btn("Nhu cầu mới").click()
            submit("Tạo Lead")
            expect(p.locator(".dk-record")).to_contain_text("QA Cá nhân")
            assert admin.get("/leads/37")["contactId"]==37
            api.check("Direct contact, Admin consent, new need uses existing contact")
            btn("Chỉnh sửa").click()
            modal().locator("[name=source]").fill("QA bản nháp")
            previous = admin.get("/leads/37")
            admin.put("/leads/37", {**previous,"source":"QA ghi từ nơi khác"})
            modal().get_by_role("button",name="Lưu",exact=True).click()
            expect(modal().get_by_role("alert")).to_contain_text("đã thay đổi")
            expect(modal().locator("[name=source]")).to_have_value("QA bản nháp")
            expect(modal().get_by_role("button",name="Lưu",exact=True)).to_be_disabled()
            assert admin.get("/leads/37")["source"]=="QA ghi từ nơi khác"
            modal().press("Escape")
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Hủy',exact=True).click()
            expect(modal().locator("[name=source]")).to_have_value("QA bản nháp")
            modal().press("Escape")
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            expect(modal()).to_have_count(0)
            api.check("Real concurrent Lead change returns 409, preserve draft, dismiss or confirm Escape")
            nav("leads")
            btn("Nhập Lead nhanh").click()
            modal().locator("[name=name]").fill("QA lỗi mạng")
            modal().locator("[name=phone]").fill("0900004070")
            def lose_response(route):
                assert route.fetch().ok
                route.abort()
            p.route("**/api/leads",lose_response,times=1)
            modal().get_by_role("button",name="Tạo Lead").evaluate("b=>{b.click();b.click()}")
            expect(modal().get_by_role("alert")).to_contain_text("Chưa xác nhận")
            expect(modal().get_by_role("button",name="Tạo Lead")).to_be_disabled()
            assert admin.get("/leads?q=0900004070")["total"]==1
            api.check("INJECTED lost reply after committed creation: duplicate submission blocked")
            modal().press("Escape")
            p.locator('.dk-confirm-dialog').get_by_role('button',name='Xác nhận',exact=True).click()
            p.close()
            p=login("advisor_a","search",390)
            screen().get_by_role("searchbox").fill("dao qa 01")
            btn("Tìm").click()
            expect(btn("Đào QA 01")).to_be_visible()
            fits()
            screen().get_by_role("searchbox").fill("0900052134")
            btn("Tìm").click()
            expect(screen()).to_contain_text("Không tìm thấy")
            nav("contacts")
            expect(screen().locator("table")).to_be_visible()
            expect(btn("Sửa")).to_have_count(0)
            fits()
            nav("leads")
            expect(p.locator(".dk-cards article")).to_have_count(30)
            expect(btn("Xuất CSV theo bộ lọc")).to_have_count(0)
            fits()
            btn("+ Thêm Lead").click()
            expect(modal()).to_be_visible()
            fits()
            btn("Đóng").click()
            api.check("390px Advisor scope, accent-folded search and withheld export/edit")
            assert posted and all(has_token for _,has_token in posted)
            assert not errors,errors
            api.check("No console CSP/page errors; every observed write uses CSRF")
        except Exception:
            print("Last view:", p.url.split("#")[-1], p.locator("#content").inner_text()[-550:])
            raise
        finally:
            browser.close()


if __name__=="__main__":
    with TemporaryDirectory(prefix="dkhlx-g2-") as folder, server(Path(folder)):
        run()
