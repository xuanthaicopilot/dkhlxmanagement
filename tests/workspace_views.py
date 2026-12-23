"""Real browser synthetic checks of calendar, table display and reporter refresh."""
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server


def run():
    a=api.Client()
    a.login("admin")
    partner=a.post("/partners",{"name":"QA lịch","active":True})["id"]
    now=datetime.now(timezone.utc)+timedelta(hours=7)
    start=now.replace(hour=12,minute=0,second=0,microsecond=0)-timedelta(hours=7)
    course=a.post("/courses",{"name":"QA lịch A1","service":"A1","partnerId":partner,
        "capacity":10,"active":True,"startAt":start.isoformat()})["id"]
    for stamp,title in [(start,"Buổi thử tuần này"),(start+timedelta(days=7),"Buổi thử tuần sau")]:
        a.post("/sessions",{"courseId":course,"title":title,"startAt":stamp.isoformat(),
            "endAt":(stamp+timedelta(hours=1)).isoformat()})
    a.post("/leads",{"name":"QA bảng hiển thị","phone":"0900003185","source":"Website","service":"A1"})
    with sync_playwright() as pw:
        path=os.getenv("DKHLX_TEST_BROWSER")
        b=pw.chromium.launch(args=["--no-sandbox"],**({"executable_path":path} if path else {}))
        p=b.new_page(viewport={"width":900,"height":900})
        errors=[]
        p.on("pageerror",lambda err: errors.append(str(err)))
        p.goto(api.BASE+"/Login?ui=razor")
        p.get_by_label("Tên đăng nhập").fill("admin")
        p.get_by_label("Mật khẩu").fill(api.PASS)
        p.get_by_role("button",name="Đăng nhập",exact=True).click()
        expect(p.get_by_role("button",name="Đăng xuất",exact=True)).to_be_visible()
        expect(p.get_by_text("DKHLX · Chạy cục bộ",exact=True)).to_be_visible()
        api.check("Local host displays its real deployment tier")
        p.goto(api.BASE+"/?ui=razor#/courses")
        period=p.get_by_label("Khoảng lịch",exact=True)
        period.select_option("week")
        expect(p.get_by_text("Buổi thử tuần này",exact=True)).to_be_visible()
        expect(p.get_by_text("Buổi thử tuần sau",exact=True)).not_to_be_visible()
        p.get_by_role("button",name="Sau",exact=True).click()
        expect(p.get_by_text("Buổi thử tuần sau",exact=True)).to_be_visible()
        expect(p.get_by_text("Buổi thử tuần này",exact=True)).not_to_be_visible()
        period.select_option("month")
        expect(p.get_by_text("Buổi thử tuần này",exact=True)).to_be_visible()
        api.check("Week navigation and month selection on existing scoped schedule")
        p.goto(api.BASE+"/?ui=razor#/leads")
        p.get_by_role("button",name="+ Thêm Lead",exact=True).click()
        p.locator('#modal input[name="followUpAt"]').fill("2026-12-16T17:30")
        expect(p.get_by_text("Giờ Việt Nam: 17:30 · 16/12/2026",exact=True)).to_be_visible()
        p.locator("#modal").get_by_role("button",name="Hủy",exact=True).click()
        p.locator("#business-confirmation-accept").click()
        p.get_by_text("Cột hiển thị",exact=True).click()
        phone=p.get_by_role("checkbox",name="Điện thoại",exact=True)
        expect(p.get_by_role("columnheader",name="Điện thoại",exact=True)).to_be_visible()
        phone.uncheck()
        expect(p.get_by_role("columnheader",name="Điện thoại",exact=True)).not_to_be_visible()
        expect(p.get_by_role("columnheader",name="Khách hàng",exact=True)).to_be_visible()
        p.get_by_role("checkbox",name="Hiển thị gọn",exact=True).check()
        expect(p.locator(".lead-table-view.compact")).to_be_visible()
        p.get_by_role("button",name="Khôi phục cột mặc định",exact=True).click()
        expect(p.get_by_role("columnheader",name="Điện thoại",exact=True)).to_be_visible()
        api.check("Lead list column chooser, default restore and compact display")
        p.goto(api.BASE+"/?ui=razor#/bug-reports")
        p.get_by_role("button",name="+ Gửi báo lỗi",exact=True).click()
        dialog=p.locator("#bug-report-dialog")
        title="QA tự làm mới sau gửi"
        dialog.get_by_label("Tóm tắt lỗi").fill(title)
        dialog.get_by_label("Bạn đã thao tác gì?").fill("Thử nhập ngày 15/12/2026 13:23.")
        dialog.get_by_label("Bạn mong đợi điều gì?").fill("Danh sách tự làm mới.")
        dialog.get_by_label("Thực tế xảy ra điều gì?").fill("Phiếu QA cô lập.")
        dialog.get_by_role("button",name="Gửi báo lỗi",exact=True).click()
        expect(dialog.get_by_role("status")).to_contain_text("Đã ghi nhận BUG-")
        dialog.get_by_role("button",name="Về công việc",exact=True).click()
        expect(p.get_by_role("button",name=title,exact=True)).to_be_visible()
        assert not errors, errors
        api.check("Report accepts numeric date and refreshes same list without manual reload")
        b.close()


if __name__=="__main__":
    with TemporaryDirectory(prefix="dkhlx-views-") as folder, server(Path(folder)):
        run()
