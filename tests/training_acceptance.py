"""Training, finance, notification and reporting smoke tests with disposable data."""
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import tempfile
import uuid

import windows_acceptance as qa

api = qa.api


def login(name="admin"):
    client = api.Client()
    client.login(name)
    return client


def run():
    admin = login()
    now = datetime.now(timezone.utc)
    vn_today = now.astimezone(timezone(timedelta(hours=7))).date()
    advisor_id = admin.post("/admin/users", {"username": "qa_advisor", "displayName": "QA Tư vấn", "role": "Advisor", "password": api.PASS})["id"]
    advisor = login("qa_advisor")
    admin.put("/pricing/service", {"service": "A1", "baseCost": 450000, "defaultQuote": 1000000})
    admin.put("/pricing/advisor", {"service": "A1", "advisorId": advisor_id, "quote": 900000})
    assert advisor.get("/pricing/quotes")[0]["advisorQuote"] == 900000
    advisor.get("/pricing", expected=403)
    partner = admin.post("/partners", {"name": "QA Đơn vị", "active": True})["id"]
    course = admin.post("/courses", {"name": "QA A1 01", "service": "A1", "partnerId": partner,
        "capacity": 5, "startAt": now.isoformat(), "active": True})["id"]
    course_2 = admin.post("/courses", {"name": "QA A1 02", "service": "A1", "partnerId": partner,
        "capacity": 5, "startAt": now.isoformat(), "active": True})["id"]
    teacher = admin.post("/instructors", {"name": "QA Giáo viên", "specialty": "Thực hành", "active": True})["id"]
    session_data = {"courseId": course, "title": "QA Thực hành", "format": "Practice", "location": "QA Sân 1", "instructorId": teacher,
        "startAt": (now-timedelta(minutes=1)).isoformat(), "endAt": (now+timedelta(minutes=59)).isoformat()}
    session_id = admin.post("/sessions", session_data)["id"]
    admin.post("/sessions", {**session_data, "courseId": course_2, "location": "QA Sân 2"}, expected=400)
    admin.post("/sessions", {**session_data, "courseId": course_2, "instructorId": None}, expected=400)
    assert admin.get("/sessions")[0]["instructor"] == "QA Giáo viên"
    api.check("Instructors and practice sessions reject overlapping staff and locations")

    lead = admin.post("/leads", {"name": "QA Ghi danh", "phone": "0900000305", "service": "A1", "source": "QA",
        "ownerId": advisor_id, "followUpAt": (now-timedelta(days=1)).isoformat()})
    assert advisor.get("/leads?sla=overdue")["total"] == 1
    state = advisor.get(f"/leads/{lead['id']}")
    lost = {"status": "Lost", "source": "QA", "service": "A1", "version": state["version"]}
    advisor.put(f"/leads/{lead['id']}", lost, expected=400)
    advisor.put(f"/leads/{lead['id']}", {**lost, "lostReason": "QA hẹn lại dịp khác"})
    state = advisor.get(f"/leads/{lead['id']}")
    assert state["lostReason"].startswith("QA ")
    advisor.put(f"/leads/{lead['id']}", {**lost, "status": "Consulting", "version": state["version"]})
    notice_data = {"scope": "Lead", "recordId": lead["id"], "channel": "SMS", "template": "FollowUp",
        "detail": "QA ngày tư vấn"}
    admin.post("/notices", notice_data, expected=400)
    consent = {"channel": "SMS", "purpose": "Consultation", "state": "Granted", "evidence": "QA đã hỏi trực tiếp"}
    admin.post(f"/leads/{lead['id']}/permission", consent)
    draft = advisor.post("/notices", notice_data)["id"]
    notices = admin.get(f"/notices/Lead/{lead['id']}")
    assert not notices["enabled"] and notices["rows"][0]["state"] == "Draft"
    admin.post(f"/notices/{draft}/send", expected=503)
    advisor.post(f"/notices/{draft}/send", expected=403)
    admin.post(f"/leads/{lead['id']}/permission", {**consent, "state": "Withdrawn"})
    advisor.post("/notices", notice_data, expected=400)
    api.check("Overdue lead, loss reason, and opt-in controls for message drafts")

    template = next(r["id"] for r in admin.get("/templates") if r["service"] == "A1")
    enrollment = admin.post("/enrollments", {"leadId": lead["id"], "partnerId": partner, "courseId": course,
        "templateId": template, "tuitionAgreed": 950000})["id"]
    record = admin.get(f"/enrollments/{enrollment}")
    enroll_edit = {"courseId": course, "partnerId": partner, "status": "Active", "handoverStatus": "NotSent", "version": record["version"]}
    contact = advisor.get(f"/contacts/{lead['contactId']}/overview")
    assert contact["contact"]["phone"].endswith("305") and "0900000305" != contact["contact"]["phone"]
    assert contact["enrollments"][0]["id"] == enrollment
    assert advisor.get("/enrollments?docs=missing&sort=name")["total"] == 1
    assert not record["courseId"] and record["requestedCourseId"] == course
    assert len([d for d in record["documents"] if d["required"]]) == 3
    assert any(a["kind"] == "Document" and not a["done"] for a in record["activities"])
    admin.put(f"/enrollments/{enrollment}", enroll_edit, expected=400)
    preview = admin.post("/office-automation/run", {"trigger": "MissingDocuments", "preview": True})
    assert preview["count"] == 1 and admin.get("/office-automation")["history"]["total"] == 0

    exam_data = {"service": "A1", "partnerId": partner, "title": "QA Đợt 1", "startsAt": (now+timedelta(days=1)).isoformat(),
        "location": "QA Trung tâm"}
    exam_id = admin.post("/exam-rounds", exam_data)["id"]
    attempt_data = {"enrollmentId": enrollment, "feeAgreed": 0}
    admin.post(f"/exam-rounds/{exam_id}/attempts", attempt_data, expected=400)
    record = api.confirm_documents(admin, enrollment)
    assert any(a["kind"] == "Document" and a["done"] for a in record["activities"])
    admin.put(f"/enrollments/{enrollment}", {**enroll_edit, "version": record["version"]})
    record = admin.get(f"/enrollments/{enrollment}")
    admin.put(f"/enrollments/{enrollment}/leave", {"until": (vn_today+timedelta(days=2)).isoformat(),
        "reason": "QA xin nghỉ", "version": record["version"]})
    admin.post(f"/exam-rounds/{exam_id}/attempts", attempt_data, expected=400)
    record = admin.get(f"/enrollments/{enrollment}")
    admin.put(f"/enrollments/{enrollment}/leave", {"until": None, "version": record["version"]})
    admin.post(f"/exam-rounds/{exam_id}/attempts", attempt_data)
    assert admin.post("/office-automation/run", {"trigger": "UpcomingExam", "preview": True})["count"] == 1
    assert admin.post("/office-automation/run", {"trigger": "UpcomingExam", "preview": False})["created"] == 1
    assert admin.post("/office-automation/run", {"trigger": "UpcomingExam", "preview": False})["created"] == 0
    api.check("Planned class, required checklist, study leave, test mode and idempotent exam reminders")

    def result(round_id, data, mark):
        row = next(r for r in admin.get("/exam-rounds") if r["id"] == round_id)
        admin.put(f"/exam-rounds/{round_id}", {**data, "startsAt": (now-timedelta(minutes=2)).isoformat(), "version": row["version"]})
        attempt = admin.get(f"/exam-rounds/{round_id}/attempts")[0]
        admin.put(f"/exam-attempts/{attempt['id']}", {"result": mark, "version": attempt["version"]})
        return attempt["id"]

    result(exam_id, exam_data, "Failed")
    next_exam = {**exam_data, "title": "QA Thi lại", "startsAt": (now+timedelta(days=2)).isoformat()}
    retry_id = admin.post("/exam-rounds", next_exam)["id"]
    assert admin.post(f"/exam-rounds/{retry_id}/attempts", {**attempt_data, "feeAgreed": 150000})["attemptNo"] == 2
    attempt_id = result(retry_id, next_exam, "Passed")
    admin.put(f"/enrollments/{enrollment}/license", {"number": "QA-BANG-01", "issuedOn": vn_today.isoformat(),
        "deliveredAt": datetime.now(timezone.utc).isoformat(), "receivedBy": "QA Người nhận", "evidence": "QA biên bản ký nhận"})
    assert admin.get(f"/enrollments/{enrollment}/training")["license"]["receivedBy"] == "QA Người nhận"
    user = {"username": "qa_student", "displayName": "QA Học viên", "role": "Student", "password": api.PASS,
        "contactId": lead["contactId"]}
    admin.post("/admin/users", user)
    student = login("qa_student")
    qr_token = admin.post(f"/sessions/{session_id}/attendance-code")["token"]
    student.post("/portal/attendance", {"token": qr_token})
    student.post("/portal/attendance", {"token": qr_token})
    student.post("/portal/attendance", {"token": qr_token[:-3]+"xwz"}, expected=400)
    admin.put(f"/sessions/{session_id}/attendance/{enrollment}", {"state": "Present", "minutes": 45})
    t = admin.get(f"/enrollments/{enrollment}/training")
    assert len(t["attendance"]) == 1 and t["attendance"][0]["minutes"] == 45
    student.get(f"/enrollments/{enrollment}/training", expected=403)
    api.check("A failed round creates a retake, pass enables signed handover, authenticated QR is idempotent")

    row = admin.get(f"/finance/{enrollment}")
    lines = [{"dueOn": (vn_today-timedelta(days=4)).isoformat(), "amount": 450000},
        {"dueOn": (vn_today+timedelta(days=10)).isoformat(), "amount": 500000}]
    admin.put(f"/finance/{enrollment}/installments", {"version": row["version"], "lines": lines})
    base_payment = {"enrollmentId": enrollment, "recipient": "DKHLX", "method": "Cash", "paidAt": now.isoformat()}
    for kind, amount, exam_ref in [("ExamReceipt", 125000, attempt_id), ("ExamRefund", 25000, attempt_id),
                                 ("TuitionReceipt", 300000, None)]:
        admin.post("/finance/payments", {**base_payment, "kind": kind, "amount": amount,
            "examAttemptId": exam_ref, "operationId": str(uuid.uuid4())})
    fees = admin.get(f"/finance/{enrollment}/details")
    assert fees["baseCostAgreed"] == 450000 and fees["examFees"][0]["paid"] == 100000
    assert [x["remaining"] for x in fees["installments"]] == [150000, 500000]
    listed = admin.get("/finance?sort=overdue")
    assert listed["totals"]["overdueAmount"] == 150000 and listed["rows"][0]["overdueDays"] == 4
    assert admin.post("/office-automation/run", {"trigger": "OverdueTuition", "preview": True})["count"] == 1
    funnel = admin.get(f"/reports/funnel?from={vn_today}&to={vn_today}&source=QA&partnerId={partner}")
    assert sum(x["tuition"] for x in funnel["rows"]) == 300000
    assert sum(x["revenue"] for x in funnel["rows"]) == 100000
    assert admin.get("/reports/live-finance")["rows"] == []
    assert advisor.get("/search?q=QA")["learners"][0]["id"] == enrollment
    assert any(r["actorName"] == "QA Tư vấn" and '"before"' in r["detail"] for r in admin.get("/admin/audit?entity=Lead&action=Update")["rows"])
    api.check("Pricing snapshots, per-installment debt and retake ledger, filtered funnel and readable audit")
    return enrollment, qr_token


def check_browser(enrollment, check_in):
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 390, "height": 844})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))

        def button(name):
            return page.get_by_role("button", name=name, exact=True)

        def heading(name):
            return page.get_by_role("heading", name=name, exact=True)

        page.goto(api.BASE+f"/#/students/{enrollment}")
        page.get_by_label("Tên đăng nhập", exact=True).fill("admin")
        page.get_by_label("Mật khẩu", exact=True).fill(api.PASS)
        button("Đăng nhập").click()
        expect(heading("Hồ sơ ghi danh")).to_be_visible()
        expect(heading("Cấp và bàn giao bằng")).to_be_visible()
        page.reload()
        expect(heading("Hồ sơ ghi danh")).to_be_visible()
        button("Mở menu").click()
        button("Lớp & lịch học").click()
        expect(heading("Lịch đào tạo")).to_be_visible()
        section = page.locator("section.panel").filter(has=heading("Lịch đào tạo"))
        section.get_by_label("Lọc trong bảng").fill("từ khóa không tồn tại")
        expect(section.get_by_text("Không có dòng khớp bộ lọc.")).to_be_visible()
        section.get_by_label("Lọc trong bảng").fill("thuc hanh")
        section.get_by_label("Sắp xếp bảng").select_option(label="Tăng dần · Nội dung")
        expect(section.get_by_text("QA Thực hành", exact=True)).to_be_visible()
        button("Điểm danh").click()
        button("Mở mã QR điểm danh").click()
        canvas = page.get_by_role("img", name="Mã QR điểm danh")
        expect(canvas).to_be_visible()
        try:
            import zxingcpp
            from PIL import Image
            from io import BytesIO
        except ImportError:
            print("QR decode check unavailable (optional zxing-cpp and Pillow verification tools).")
        else:
            codes=zxingcpp.read_barcodes(Image.open(BytesIO(canvas.screenshot())))
            assert len(codes)==1 and codes[0].text.startswith(api.BASE+"/#/check-in/")
        screenshot = os.getenv("DKHLX_QA_TRAINING_SCREENSHOT")
        if screenshot:
            button("Đóng").click()
            page.screenshot(path=screenshot, animations="disabled")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors
        student = browser.new_page(viewport={"width": 390, "height": 844})
        student.goto(api.BASE+"/#/check-in/"+check_in)
        student.get_by_label("Tên đăng nhập", exact=True).fill("qa_student")
        student.get_by_label("Mật khẩu", exact=True).fill(api.PASS)
        student.get_by_role("button", name="Đăng nhập").click()
        student.get_by_role("button", name="Xác nhận có mặt").click()
        expect(student.get_by_role("status")).to_contain_text("Đã ghi nhận có mặt")
        browser.close()
    api.check("Edge 390 px: bookmarked record, table filters and sort, training and student QR login")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-training-") as root, qa.server(Path(root)):
        enrollment, token = run()
        check_browser(enrollment, token)
