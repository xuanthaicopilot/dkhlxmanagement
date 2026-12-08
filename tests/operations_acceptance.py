"""Operational acceptance against a Release server using synthetic records only."""
from concurrent.futures import ThreadPoolExecutor
from copy import copy
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
import tempfile
from urllib.request import HTTPCookieProcessor
import uuid

from playwright.sync_api import expect, sync_playwright
from windows_acceptance import api, server


def moment(minutes=0):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()


def login(username="admin"):
    client = api.Client()
    client.login(username)
    return client


def staff(admin, username, role, **extra):
    return admin.post("/admin/users", {
        "username":username, "displayName":username, "role":role, "password":api.PASS, **extra
    })["id"]


def lead(admin, number, owner, **extra):
    return admin.post("/leads", {
        "name":f"QA Lead {number}", "phone":f"090000{number:04}", "service":"A1",
        "ownerId":owner, "source":"Website", "referralSource":"QA mã giới thiệu",
        "consent":True, "consentChannel":"InPerson", "consentAt":moment(), "consentEvidence":"Giả lập", **extra
    })["id"]


def listing(client, queue=""):
    return {item["id"]:item for item in client.get("/activities?queue="+queue)}


def update_work(client, work, action, **fields):
    return client.post(f"/activities/{work['id']}/action", {"version":work["version"], "action":action, **fields})


def transfer_payload(admin, scope, record, owner):
    preview = admin.get(f"/assignments/{scope}/{record}")
    return preview, {
        "version":preview["version"], "ownerId":owner, "reason":"QA bàn giao",
        "items":[{"id":x["id"],"version":x["version"]} for x in preview["items"]]
    }


def concurrent_requests(admin, path, payloads, allowed):
    source = next(handler for handler in admin.opener.handlers if isinstance(handler, HTTPCookieProcessor))
    clients = []
    for _ in payloads:
        client = api.Client()
        client.csrf = admin.csrf
        destination = next(handler for handler in client.opener.handlers if isinstance(handler, HTTPCookieProcessor))
        for cookie in source.cookiejar:
            destination.cookiejar.set_cookie(copy(cookie))
        clients.append(client)
    def invoke(pair):
        client, payload = pair
        try:
            client.post(path, payload)
            return 200
        except AssertionError as error:
            status = re.search(r"expected 200, got (\d+),", str(error))
            if not status or int(status[1]) not in allowed:
                raise
            return int(status[1])
    with ThreadPoolExecutor(max_workers=len(clients)) as pool:
        return sorted(pool.map(invoke, zip(clients,payloads)))


def business_checks():
    admin = login()
    ids = {name:staff(admin,name,role) for name,role in [
        ("qa_ctv_a","Advisor"),("qa_ctv_b","Advisor"),("qa_ctv_c","Advisor"),
        ("qa_coord","Coordinator"),("qa_finance","Finance")]}
    old, new, specialist, finance = (login(name) for name in ["qa_ctv_a","qa_ctv_b","qa_coord","qa_finance"])
    admin_id = admin.get("/me")["id"]

    past = moment(-90)
    record = lead(admin, 501, ids["qa_ctv_a"], followUpAt=past)
    copied = admin.post("/leads", {
        "contactId":admin.get(f"/leads/{record}")["contactId"],"source":"QA","service":"A1","ownerId":ids["qa_ctv_b"]
    })["id"]
    new.get(f"/leads/{record}",expected=404)
    assert new.get(f"/leads/{copied}")["ownerId"] == ids["qa_ctv_b"]
    task_id = admin.post("/activities",{"leadId":record,"title":"QA gọi đặt lịch","kind":"Call","dueAt":past})["id"]
    assert listing(old)[task_id]["createdBy"] == admin_id
    assert listing(old)[task_id]["ownerId"] == ids["qa_ctv_a"] and task_id not in listing(new)
    api.check("Admin creates work for the Lead's CTV; another Lead on the same Contact can have a different CTV")

    current = next(x for x in listing(old,"closing").values() if x["leadId"]==record)
    current_id = current["id"]
    assert not current["done"] and current_id not in listing(old,"overdue")
    assert admin.post("/activities",{"leadId":record,"title":"QA cùng lịch","kind":"Appointment","dueAt":past})["id"] == current_id
    assert not admin.get("/reports/attribution")["rows"]
    next_slot = moment(90)
    successor = update_work(old,current,"Reschedule",dueAt=next_slot,reason="QA khách xin dời")["nextId"]
    snapshot = listing(old)
    assert snapshot[current_id]["outcome"] == "Rescheduled" and snapshot[current_id]["originalDueAt"] == snapshot[current_id]["dueAt"]
    assert snapshot[successor]["previousActivityId"] == current_id
    assert admin.get(f"/leads/{record}")["followUpAt"] == snapshot[successor]["dueAt"]
    update_work(old, snapshot[task_id],"Wait",reviewAt=moment(60),reason="QA đợi phản hồi")
    assert task_id in listing(old,"waiting") and task_id not in listing(old,"overdue")
    update_work(old, listing(old)[task_id],"Reschedule",dueAt=moment(120),reason="QA hẹn gọi lại")
    assert listing(old)[task_id]["originalDueAt"] == snapshot[task_id]["originalDueAt"]
    api.check("Past appointment awaits confirmation, rescheduling preserves old appointment, and waiting is separate from overdue")

    meeting = admin.post("/activities",{"leadId":record,"title":"QA gặp trực tiếp","kind":"Appointment","dueAt":moment(-1)})["id"]
    update_work(admin,listing(admin)[meeting],"Complete",outcome="Met",actualAt=moment(),
                nextStep="QA ghi danh",performerId=ids["qa_ctv_a"])
    completed = listing(admin)[meeting]
    assert completed["performedBy"] == ids["qa_ctv_a"] and completed["closedBy"] == admin_id and completed["completedAt"]
    before = admin.get("/reports/attribution")["rows"][0]
    assert before["attribution"]["creditedTo"] == ids["qa_ctv_a"] and before["assignment"]["ownerId"] == ids["qa_ctv_a"]

    protected = admin.post("/activities",{
        "leadId":record,"title":"QA việc chuyên trách","kind":"Document","ownerId":ids["qa_coord"],"dueAt":next_slot
    })["id"]
    preview, change = transfer_payload(admin,"Lead",record,ids["qa_ctv_b"])
    assert {x["id"] for x in preview["items"]} == {successor,task_id}
    assert protected in {x["id"] for x in preview["retained"]}
    admin.post(f"/assignments/Lead/{record}",change)
    assert {successor,task_id}.issubset(listing(new))
    assert protected in listing(specialist) and {successor,task_id}.isdisjoint(listing(old))
    assert f"task-{successor}@dkhlx".encode() not in old.get("/calendar/export.ics",raw=True)
    assert f"task-{successor}@dkhlx".encode() in new.get("/calendar/export.ics",raw=True)
    old.get(f"/leads/{record}",expected=404)
    old.get(f"/activities/{successor}/history",expected=404)
    admin.get(f"/activities/{successor}/history")
    assert listing(admin)[meeting]["performedBy"] == ids["qa_ctv_a"]
    api.check("Confirmed encounter tracks performer and confirmer; transfer moves open work, preserves specialists and revokes prior record/calendar scope")

    competing = lead(admin,502,ids["qa_ctv_a"])
    _, first = transfer_payload(admin,"Lead",competing,ids["qa_ctv_b"])
    _, second = transfer_payload(admin,"Lead",competing,ids["qa_ctv_c"])
    assert concurrent_requests(admin,f"/assignments/Lead/{competing}",[first,second],{409}) == [200,409]
    assert len(admin.get(f"/assignments/Lead/{competing}")["history"]) == 2
    api.check("Concurrent CTV transfers accept exactly one version and append one change")

    partner = admin.post("/partners",{"name":"QA trường đối tác","active":True})["id"]
    course = admin.post("/courses",{"name":"QA lớp 1 chỗ","service":"A1","partnerId":partner,
        "capacity":1,"startAt":moment(120),"active":True})["id"]
    template = next(t["id"] for t in admin.get("/templates") if t["service"]=="A1" and t["active"])
    enroll = {"templateId":template,"partnerId":partner,"courseId":course,"tuitionAgreed":1000000}
    assert concurrent_requests(admin,"/enrollments",[{**enroll,"leadId":record},{**enroll,"leadId":record}],{400}) == [200,400]
    rows = admin.get("/enrollments")["rows"]
    enrolled = rows[0]["id"] if admin.get(f"/leads/{record}")["status"] == "Converted" else admin.post(
        "/enrollments",{**enroll,"courseId":None,"leadId":record})["id"]
    state = admin.get(f"/enrollments/{enrolled}")
    assert state["ownerId"] == ids["qa_ctv_b"]
    work = listing(admin)
    debt, = [x for x in listing(finance).values() if x["enrollmentId"] == enrolled and x["kind"]=="Finance"]
    assert debt["ownerId"] == ids["qa_finance"] and not debt["done"] and debt["title"] == "Theo dõi công nợ học phí"
    assert work[task_id]["outcome"] == "Cancelled"
    assert work[successor]["enrollmentId"] == enrolled and work[successor]["leadId"] is None
    old.get(f"/enrollments/{enrolled}",expected=404)
    api.check("Concurrent requests convert the Lead once and preserve appointment and CTV scope")

    _, assign_enrollment = transfer_payload(admin,"Enrollment",enrolled,ids["qa_ctv_c"])
    admin.post(f"/assignments/Enrollment/{enrolled}",assign_enrollment)
    new.get(f"/enrollments/{enrolled}",expected=404)
    assert listing(login("qa_ctv_c"))[successor]["ownerId"] == ids["qa_ctv_c"]
    assert listing(specialist)[protected]["ownerId"] == ids["qa_coord"]
    state = admin.get(f"/enrollments/{enrolled}")
    staff(admin,"qa_partner","Partner",partnerId=partner)
    staff(admin,"qa_student","Student",contactId=state["contactId"])
    partner_user, student = login("qa_partner"), login("qa_student")
    edit = {"courseId":state["courseId"],"partnerId":partner,"status":"Active",
            "handoverStatus":"Sent","handoverEvidence":"Đã xác nhận giả","version":state["version"]}
    admin.put(f"/enrollments/{enrolled}",edit)
    shared = partner_user.get(f"/portal/enrollments/{enrolled}")
    assert "referralAgreed" not in shared and all("notes" not in row for row in shared["steps"])

    other_partner = admin.post("/partners",{"name":"QA trường mới","active":True})["id"]
    staff(admin,"qa_partner_new","Partner",partnerId=other_partner)
    other_portal = login("qa_partner_new")
    version = admin.get(f"/enrollments/{enrolled}")["version"]
    bare = {"courseId":None,"partnerId":other_partner,"status":"Active","handoverStatus":"NotSent","version":version}
    admin.put(f"/enrollments/{enrolled}",bare)
    partner_user.get(f"/portal/enrollments/{enrolled}",expected=404)
    other_portal.get(f"/portal/enrollments/{enrolled}",expected=404)
    edit = {**edit,"courseId":None,"partnerId":other_partner}
    version = admin.get(f"/enrollments/{enrolled}")["version"]
    admin.put(f"/enrollments/{enrolled}",{**edit,"version":version})
    assert other_portal.get(f"/portal/enrollments/{enrolled}")["handoverStatus"] == "Sent"
    receipt = {"enrollmentId":enrolled,"kind":"TuitionReceipt","recipient":"DKHLX","method":"Cash","amount":400000,
               "paidAt":moment(),"operationId":str(uuid.uuid4()),"reference":"QA-WF-THU"}
    receipt_id = finance.post("/finance/payments",receipt)["id"]
    state = admin.get(f"/enrollments/{enrolled}")
    admin.put(f"/enrollments/{enrolled}",{**edit,"status":"Cancelled","version":state["version"]})
    partner_user.get(f"/portal/enrollments/{enrolled}",expected=404)
    other_portal.get(f"/portal/enrollments/{enrolled}",expected=404)
    assert student.get(f"/portal/enrollments/{enrolled}")["tuitionPaid"] == 400000
    assert listing(admin)[successor]["outcome"] == "Cancelled"
    assert listing(finance)[debt["id"]]["done"]
    assert any(x["title"]=="Đối soát thu / hoàn hồ sơ đã hủy" and x["enrollmentId"]==enrolled and not x["done"]
               for x in listing(finance).values())
    finance.post("/finance/payments",{**receipt,"operationId":str(uuid.uuid4())},expected=400)
    refund_id = finance.post("/finance/payments",{**receipt,"kind":"TuitionRefund","amount":100000,
        "operationId":str(uuid.uuid4()),"reference":"QA-WF-HOAN"})["id"]
    assert student.get(f"/portal/enrollments/{enrolled}")["tuitionPaid"] == 300000
    api.check("Partner handover resets on change; cancellation revokes partner scope and preserves learner tuition, leaves Finance work and permits refunds only")

    events = finance.get("/reports/attribution")["rows"]
    met = next(e for e in events if e["attribution"]["kind"]=="Met")
    enrolled_event = next(e for e in events if e["attribution"]["enrollmentId"]==enrolled)
    assert met["attribution"]["creditedTo"] == ids["qa_ctv_a"]
    assert enrolled_event["attribution"]["creditedTo"] == ids["qa_ctv_b"]
    assert {row["id"] for row in met["ledger"]} == {receipt_id,refund_id}
    assert met["assignment"]["id"] == before["assignment"]["id"]
    old.get("/reports/attribution",expected=403)
    admin.post(f"/admin/users/{ids['qa_ctv_c']}/disable")
    open_disabled = lead(admin,503,ids["qa_ctv_b"])
    admin.post(f"/admin/users/{ids['qa_ctv_b']}/disable")
    assert open_disabled in {x["id"] for x in admin.get("/assignments/unassigned") if x["scope"]=="Lead"}
    api.check("Trial attribution traces historical owners, separate receipt/refund ledger and disabled CTV recovery")


def browser_checks():
    admin = login()
    advisor_id = staff(admin,"qa_mobile_ctv","Advisor")
    record = lead(admin,601,advisor_id,followUpAt=moment(-60))
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        def sign_in(tab,name):
            tab.goto(api.BASE+"/Login")
            tab.get_by_label("Tên đăng nhập").fill(name)
            tab.get_by_label("Mật khẩu").fill(api.PASS)
            tab.get_by_role("button",name="Đăng nhập").click()
            expect(tab.locator("#profile")).not_to_be_empty()
        sign_in(page,"admin")
        page.get_by_role("button",name="Mở menu").click()
        page.get_by_role("button",name="Công việc",exact=True).click()
        page.get_by_role("button",name="+ Tạo công việc",exact=True).click()
        form = page.get_by_role("dialog")
        form.get_by_label("Nội dung").fill("QA việc từ giao diện")
        form.get_by_label("Người xử lý").select_option(advisor_id)
        form.get_by_role("button",name="Lưu",exact=True).click()
        expect(page.get_by_text("QA việc từ giao diện",exact=True)).to_be_visible()
        expect(page.get_by_role("dialog")).not_to_be_visible()
        page.close()
        mobile = browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        sign_in(mobile,"qa_mobile_ctv")
        mobile.get_by_role("button",name="Mở menu").click()
        mobile.get_by_role("button",name="Công việc",exact=True).click()
        mobile.get_by_role("button",name="Cần chốt",exact=True).click()
        mobile.get_by_role("button",name="Chốt kết quả",exact=True).click()
        form = mobile.get_by_role("dialog")
        form.locator("select[name=outcome]").select_option("Met", timeout=5000)
        form.get_by_label("Bước tiếp theo").fill("QA gọi xác nhận ghi danh")
        form.get_by_role("button",name="Lưu",exact=True).click()
        expect(form).not_to_be_visible()
        assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth")
        meeting = admin.get("/reports/attribution")["rows"][0]["attribution"]
        assert meeting["leadId"] == record and meeting["ownerId"] == advisor_id
        api.check("Live Edge at 390 px: Admin creates work for a CTV and CTV confirms a meeting")
        browser.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-operations-api-") as directory, server(Path(directory)):
        business_checks()
    with tempfile.TemporaryDirectory(prefix="dkhlx-operations-ui-") as directory, server(Path(directory)):
        browser_checks()
    print(f"PASS: {api.count} operational scenarios with synthetic data.")
