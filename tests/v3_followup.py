"""Close local V3 QA cases left open in the first release review."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from unittest.mock import patch
from uuid import uuid4

import smoke_api as api
import windows_acceptance as qa
from v3_acceptance import admin, iso, new_enrollment


def account(client, username, role, **scope):
    user = client.post("/admin/users", {"username": username, "displayName": username,
        "role": role, "password": api.PASS, **scope})
    session = api.Client()
    session.login(username)
    return user["id"], session


def timestamp(value):
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def course_payload(partner, start, name, capacity=1):
    end = start + timedelta(days=7)
    return {"name": name, "partnerId": partner, "service": "A1", "active": True, "capacity": capacity,
        "startAt": start.isoformat(), "endAt": end.isoformat()}


def course_move(client, enrollment, course, expected=200):
    version = client.get(f"/enrollments/{enrollment}")["version"]
    return client.put(f"/v3/enrollments/{enrollment}/course",
        {"courseId": course, "version": version, "reasonCode": "Assignment"}, expected=expected)


def set_handover(client, enrollment, partner, handover, status="Active"):
    row = client.get(f"/enrollments/{enrollment}")
    client.put(f"/enrollments/{enrollment}", {"partnerId": partner, "courseId": row["courseId"] if status != "Cancelled" else None,
        "status": status, "handoverStatus": handover, "handoverEvidence": "QA:HANDOVER",
        "version": row["version"]})


def partner_accept(partner, enrollment):
    public = f"/portal/enrollments/{enrollment}"
    partner.put(public + "/handover", {"status": "Accepted", "version": partner.get(public)["version"]})


def handover_checks(client, school, first_partner):
    other = client.post("/partners", {"name": "QA đối tác mới", "active": True})["id"]
    _, second_partner = account(client, "qa_other_partner", "Partner", partnerId=other)
    _, enrollment = new_enrollment(client, "A1", "0900010001", school)
    documents = f"/v3/enrollments/{enrollment}/documents"
    set_handover(client, enrollment, school, "Sent")
    partner_accept(first_partner, enrollment)
    assert first_partner.get(documents)["total"] > 0

    client.put(f"/partners/{school}", {"name": "QA trường", "active": False})
    first_partner.get(documents, expected=404)
    client.put(f"/partners/{school}", {"name": "QA trường", "active": True})
    set_handover(client, enrollment, school, "NotSent")
    first_partner.get(documents, expected=404)
    set_handover(client, enrollment, school, "Sent")
    partner_accept(first_partner, enrollment)

    set_handover(client, enrollment, other, "NotSent")
    first_partner.get(documents, expected=404)
    second_partner.get(documents, expected=404)
    set_handover(client, enrollment, other, "Sent")
    partner_accept(second_partner, enrollment)
    assert second_partner.get(documents)["total"] > 0
    set_handover(client, enrollment, other, "NotSent", status="Cancelled")
    second_partner.get(documents, expected=404)

    history = client.get(f"/v3/enrollments/{enrollment}/handovers")["rows"]
    assert [row["state"] for row in reversed(history)] == ["Sent", "Accepted", "Revoked", "Sent", "Accepted",
        "Revoked", "Sent", "Accepted", "Revoked"]
    assert history[3]["previousPartnerId"] == school and history[3]["partnerId"] == other
    print("QA-P03 PASS: deactivation, revocation, transfer and cancellation immediately cut portal access and retain history")


def make_workflow(client):
    base = next(t for t in client.get("/templates") if t["service"] == "A1" and t["active"])
    steps = [
        {"code": "first", "title": "Ngày nhận hồ sơ", "required": True, "role": "Coordinator", "anchor": "Enrollment",
         "dueDays": 1, "evidenceRequired": True},
        {"code": "second", "title": "Ngày sau khi xác minh", "required": False, "role": "Coordinator", "anchor": "PreviousStep",
         "dueDays": 2, "prerequisite": "first"},
        {"code": "handover", "title": "Điểm bàn giao", "required": False, "role": "Coordinator", "anchor": "Handover",
         "dueDays": 3},
        {"code": "course", "title": "Điểm khai giảng", "required": False, "role": "Coordinator", "anchor": "CourseStart",
         "dueDays": 4},
    ]
    drafted = client.post("/v3/workflows", {"previousId": base["id"], "name": "QA theo dõi", "policyRef": "QA:FOLLOW-UP",
        "steps": steps})
    client.put(f"/v3/workflows/{drafted['id']}/publish", {"version": drafted["version"], "effectiveAt": iso()})
    return base["id"]


def transition(client, enrollment, position, state, expected=200, **details):
    row = client.get(f"/enrollments/{enrollment}")["steps"][position]
    return client.put(f"/v3/enrollments/{enrollment}/steps/{row['id']}",
        {"version": row["version"], "status": state, **details}, expected=expected)


def workflow_checks(client, enrollment, advisor, school, partner):
    row = client.get(f"/enrollments/{enrollment}")
    first_id = row["steps"][0]["id"]
    assert timestamp(row["steps"][0]["dueAt"]) - timestamp(row["createdAt"]) == timedelta(days=1)
    assert all(item["dueAt"] is None for item in row["steps"][1:])
    transition(advisor, enrollment, 0, "Done", expected=403, evidenceRef="QA:DOC")
    transition(client, enrollment, 1, "Done", expected=400)
    transition(client, enrollment, 0, "Skipped", expected=400, reasonCode="Other")
    transition(client, enrollment, 0, "Done", evidenceRef="QA:DOC")
    row = client.get(f"/enrollments/{enrollment}")
    assert timestamp(row["steps"][1]["dueAt"]) - timestamp(row["steps"][0]["completedAt"]) == timedelta(days=2)
    transition(client, enrollment, 1, "Done")
    transition(client, enrollment, 0, "Pending", expected=400, reasonCode="Correction")
    transition(client, enrollment, 1, "Pending", reasonCode="Correction")
    transition(client, enrollment, 0, "Pending", expected=400)
    transition(client, enrollment, 0, "Pending", reasonCode="Correction")
    first = client.get(f"/enrollments/{enrollment}")["steps"][0]
    assert first["status"] == "Pending" and first["completedAt"] is None
    assert client.get(f"/v3/audit?scope=JourneyStep&recordId={first_id}")["total"] == 2
    print("QA-W02 PASS: prerequisite, assigned-role and skip guards, allowed reopen and audit entries")

    set_handover(client, enrollment, school, "Sent")
    assert client.get(f"/enrollments/{enrollment}")["steps"][2]["dueAt"] is None
    partner_accept(partner, enrollment)
    row = client.get(f"/enrollments/{enrollment}")
    assert timestamp(row["steps"][2]["dueAt"]) - timestamp(row["handoverAt"]) == timedelta(days=3)


def enroll_once(client, partner, course, base):
    lead = client.post("/leads", {"name": "QA chuyển đổi đồng thời", "phone": "0900010003", "source": "QA conversion", "service": "A1"})
    request = {"leadId": lead["id"], "templateId": base, "partnerId": partner, "courseId": course}
    actors = (client, admin())
    def convert(actor):
        try:
            return actor.post("/enrollments", request)["id"]
        except AssertionError as error:
            assert "got 400" in str(error) or "got 409" in str(error), error
            return None
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(convert, actors))
    winner, = (result for result in outcomes if result is not None)
    listing = client.get(f"/enrollments?q=0900010003")
    assert listing["total"] == 1 and listing["rows"][0]["id"] == winner
    row = client.get(f"/enrollments/{winner}")
    assert row["courseId"] is None and row["requestedCourseId"] == course and row["documents"]
    assert client.get(f"/leads/{lead['id']}")["status"] == "Converted"
    return winner


def schedule_checks(client, enrollment, contact, school, start):
    lesson = {"title": "QA lịch chính", "location": "QA phòng chính", "startAt": start.isoformat(),
        "endAt": (start + timedelta(hours=1)).isoformat(), "format": "Theory"}
    course_data = course_payload(school, start, "QA lớp chính")
    client.post("/courses", {**course_data, "endAt": (start - timedelta(days=1)).isoformat()}, expected=400)
    course = client.post("/courses", course_data)["id"]
    session = client.post("/sessions", {**lesson, "courseId": course})["id"]
    client.put(f"/sessions/{session}", {**lesson, "courseId": course, "endAt": lesson["startAt"]}, expected=400)
    client.put(f"/sessions/{session}", {**lesson, "courseId": course, "title": "QA lịch đã sửa"})
    other = client.post("/courses", course_payload(school, start, "QA lớp khác"))["id"]
    client.post("/sessions", {**lesson, "courseId": other, "title": "QA lịch lớp khác", "location": "QA phòng khác"})
    api.confirm_documents(client, enrollment)
    course_move(client, enrollment, course)
    _, student = account(client, "qa_schedule_student", "Student", contactId=contact)
    visible, = student.get(f"/portal/enrollments/{enrollment}")["sessions"]
    assert visible["id"] == session and visible["title"] == "QA lịch đã sửa"
    assert timestamp(client.get(f"/enrollments/{enrollment}")["steps"][3]["dueAt"]) - start == timedelta(days=4)
    return course, course_data, lesson, session, other, student


def appointment_checks(client, advisor_id, advisor):
    now = datetime.now(timezone.utc).replace(microsecond=0)
    vietnam = timezone(timedelta(hours=7))
    midnight = now.astimezone(vietnam).replace(hour=0, minute=0, second=0)
    lead = client.post("/leads", {"name": "QA lịch UTC+7", "source": "QA", "service": "A1",
        "phone": "0900010005", "ownerId": advisor_id})
    def create(kind, title, due):
        return advisor.post("/activities", {"leadId": lead["id"], "kind": kind, "title": title, "dueAt": due.isoformat()})["id"]
    yesterday = create("Appointment", "QA trước đầu ngày", midnight - timedelta(seconds=1))
    today = create("Appointment", "QA đầu ngày", midnight)
    tomorrow = create("Appointment", "QA đầu ngày sau", midnight + timedelta(days=1))
    queue = {item["id"] for item in advisor.get("/activities?queue=today")}
    assert today in queue and yesterday not in queue and tomorrow not in queue

    def get(id):
        return next(row for row in advisor.get("/activities") if row["id"] == id)
    def action(id, kind, **fields):
        return advisor.post(f"/activities/{id}/action", {"action": kind, "version": get(id)["version"], **fields})
    action(yesterday, "Complete", outcome="NoShow", actualAt=now.isoformat(), nextStep="QA ghi nhận vắng")
    assert get(yesterday)["outcome"] == "NoShow" and get(yesterday)["ownerId"] == advisor_id
    successor = action(today, "Reschedule", dueAt=(now + timedelta(hours=3)).isoformat(), reason="QA dời")["nextId"]
    old = get(today)
    assert old["outcome"] == "Rescheduled" and timestamp(old["originalDueAt"]) == midnight
    moved = get(successor)
    assert moved["previousActivityId"] == today and moved["ownerId"] == advisor_id
    history = advisor.get(f"/activities/{today}/history")[0]
    assert history["action"] == "Reschedule" and history["previousOwnerId"] == advisor_id

    call = create("Call", "QA theo dõi sau hẹn", now)
    action(call, "Wait", reviewAt=(now + timedelta(hours=4)).isoformat(), reason="QA chờ phản hồi")
    waiting = advisor.get("/activities?queue=waiting")
    assert any(row["id"] == call and row["reviewAt"] is not None and row["ownerId"] == advisor_id for row in waiting)
    print("QA-A01 PASS: UTC+7 day boundaries, reschedule history, NoShow, and waiting review retain the assigned owner")


def automation_checks(folder):
    with qa.server(folder):
        client = admin()
        school = client.post("/partners", {"name": "QA trường", "active": True})["id"]
        _, partner = account(client, "qa_school_partner", "Partner", partnerId=school)
        handover_checks(client, school, partner)
        advisor_id, advisor = account(client, "qa_workflow_advisor", "Advisor")
        appointment_checks(client, advisor_id, advisor)
        base = make_workflow(client)
        lead, enrollment = new_enrollment(client, "A1", "0900010002", school, prev=base, owner=advisor_id)
        workflow_checks(client, enrollment, advisor, school, partner)
        start = (datetime.now(timezone.utc) + timedelta(days=1)).replace(microsecond=0)
        course, course_data, lesson, session, other, student = schedule_checks(client, enrollment, lead["contactId"], school, start)
        queued = enroll_once(client, school, other, base)
        api.confirm_documents(client, queued)
        course_move(client, queued, other)
        course_move(client, enrollment, other, expected=409)
        assert client.get(f"/enrollments/{enrollment}")["courseId"] == course
        print("QA-S03 PASS: simultaneous conversion has one enrollment and one confirmed seat; a full class rejects further placement")

        client.put(f"/courses/{course}", {**course_data, "active": False})
        client.put(f"/sessions/{session}", {**lesson, "courseId": course, "title": "QA lỗi"}, expected=400)
        assert student.get(f"/portal/enrollments/{enrollment}")["sessions"][0]["title"] == "QA lịch đã sửa"
        course_move(client, queued, course, expected=400)
        print("QA-C04 PASS: bad dates rejected, valid session edits persisted, retired class kept historical sessions and portal scope")

        assert client.get("/calendar/status")["configured"] is False
        preview = {"trigger": "UpcomingCourse", "preview": True}
        assert client.post("/office-automation/run", preview)["enrollmentIds"] == [queued]
        dispatch = {**preview, "preview": False}
        assert client.post("/office-automation/run", dispatch)["created"] == 1
        assert client.post("/office-automation/run", dispatch)["created"] == 0
        first_run, = client.get("/office-automation?trigger=UpcomingCourse")["history"]["rows"]
        assert first_run["key"] == f"course:{queued}:{other}"
        open_task, = (task for task in client.get("/activities") if task["enrollmentId"] == queued and task["kind"] == "Training")
        assert timestamp(open_task["dueAt"]) == start
        set_handover(client, queued, school, "NotSent", status="Cancelled")
        assert client.post("/office-automation/run", preview)["count"] == 0
        another = client.post("/courses", course_payload(school, start, "QA lịch chạy nền"))["id"]
        _, still_active = new_enrollment(client, "A1", "0900010004", school, prev=base)
        api.confirm_documents(client, still_active)
        course_move(client, still_active, another)

    with patch.dict(os.environ, {"OfficeAutomation__Enabled": "True"}), qa.server(folder):
        client = admin()
        for _ in range(50):
            history = client.get("/office-automation?trigger=UpcomingCourse")["history"]["rows"]
            if any(row["enrollmentId"] == still_active and row["result"] == "TaskCreated" for row in history):
                break
            time.sleep(0.2)
        else:
            raise AssertionError(history)
        assert {row["key"] for row in history} == {f"course:{queued}:{other}", f"course:{still_active}:{another}"}
        task = next(row for row in client.get("/activities") if row["id"] == open_task["id"])
        assert task["state"] == "Done" and task["outcome"] == "Cancelled" and task["done"]
        assert client.get("/calendar/status")["configured"] is False
    print("QA-W04 PASS: all four date anchors, stable reminder key and no duplicate task")
    print("QA-A03 PASS: background restart processes active records without reminding cancelled records; external calendar remains disabled")


def effective_version_checks(folder):
    with patch.dict(os.environ, {"V3__Modules__Finance": "false"}), qa.server(folder):
        client = admin()
        school = client.post("/partners", {"name": "QA đơn vị hai kỳ", "active": True})["id"]
        _, legacy = new_enrollment(client, "A1", "0900010011", school, tuition=250000)

    with qa.server(folder):
        client = admin()
        local_today = datetime.now(timezone(timedelta(hours=7))).date()
        today, tomorrow = (local_today + timedelta(days=days) for days in (0, 1))
        agreement = {"serviceCode": "A1", "startsOn": today.isoformat(), "endsBefore": tomorrow.isoformat()}
        first_agreement = client.post(f"/v3/partners/{school}/agreements", {**agreement, "termsRef": "QA:AGREEMENT-V1"})
        next_agreement = client.post(f"/v3/partners/{school}/agreements",
            {**agreement, "startsOn": tomorrow.isoformat(), "endsBefore": None, "termsRef": "QA:AGREEMENT-V2"})
        price = {**agreement, "partnerId": school, "tuition": 500000, "referral": 0}
        first_price = client.post("/v3/finance/prices", {**price, "termsRef": "QA:PRICE-V1"})
        next_price = client.post("/v3/finance/prices",
            {**price, "startsOn": tomorrow.isoformat(), "endsBefore": None, "tuition": 600000, "termsRef": "QA:PRICE-V2"})
        _, first = new_enrollment(client, "A1", "0900010012", school, first_price["id"])
        lead = client.post("/leads", {"name": "QA hai kỳ", "phone": "0900010013", "source": "QA", "service": "A1"})
        template = next(t["id"] for t in client.get("/templates") if t["service"] == "A1" and t["active"])
        new_request = {"leadId": lead["id"], "templateId": template, "partnerId": school}
        client.post("/enrollments", {**new_request, "priceVersionId": next_price["id"]}, expected=400)
        assert client.get(f"/leads/{lead['id']}")["status"] == "New"
        def snapshot(enrollment):
            return client.get(f"/v3/enrollments/{enrollment}/receivable")
        original = snapshot(first)["terms"]
        assert original["agreementId"] == first_agreement["id"] and original["priceId"] == first_price["id"]
        assert original["tuition"] == 500000

        # Move only synthetic effective dates so the real API can cross midnight without changing the system clock.
        with closing(sqlite3.connect(folder / "data" / "dkhlx.db")) as db:
            db.execute("UPDATE V3Agreements SET StartsOn=date(StartsOn,'-1 day'), EndsBefore=date(EndsBefore,'-1 day') "
                       "WHERE Id IN (?,?)", (first_agreement["id"], next_agreement["id"]))
            db.execute("UPDATE V3Prices SET StartsOn=date(StartsOn,'-1 day'), EndsBefore=date(EndsBefore,'-1 day') "
                       "WHERE Id IN (?,?)", (first_price["id"], next_price["id"]))
            db.commit()
        client.post("/enrollments", {**new_request, "priceVersionId": first_price["id"]}, expected=400)
        after = client.post("/enrollments", {**new_request, "priceVersionId": next_price["id"]})["id"]
        terms = snapshot(after)["terms"]
        assert terms["agreementId"] == next_agreement["id"] and terms["priceId"] == next_price["id"] and terms["tuition"] == 600000
        assert snapshot(first)["terms"] == original
        actual_legacy = snapshot(legacy)
        assert actual_legacy["terms"] is None and actual_legacy["tuitionAgreed"] == 250000
    print("QA-P02 PASS: agreement version changes across a simulated effective-date boundary; old enrollment unchanged")
    print("QA-F01 PASS: future and expired price versions rejected; after activation a new enrollment snapshots the new price")


def cancellation_finance_checks(folder):
    with qa.server(folder):
        client = admin()
        finance_id, finance = account(client, "qa_manual_refund", "Finance")
        partner = client.post("/partners", {"name": "QA hủy sau khi thu", "active": True})["id"]
        _, enrollment = new_enrollment(client, "A1", "0900010014", partner, tuition=500000)
        draft = {"enrollmentId": enrollment, "kind": "TuitionReceipt", "recipient": "DKHLX", "method": "Cash",
            "amount": 200000, "paidAt": iso(), "operationId": str(uuid4()), "reference": "QA:PARTIAL"}
        receipt = finance.post("/finance/payments", draft)["id"]
        original, = finance.get(f"/finance/{enrollment}")["payments"]
        set_handover(client, enrollment, partner, "NotSent", status="Cancelled")
        assert finance.get(f"/finance/{enrollment}")["payments"] == [original]
        task, = (row for row in finance.get("/activities") if row["enrollmentId"] == enrollment and not row["done"])
        assert task["ownerId"] == finance_id and task["title"] == "Đối soát thu / hoàn hồ sơ đã hủy"
        finance.post("/finance/payments", {**draft, "operationId": str(uuid4())}, expected=400)
        refund = finance.post("/finance/payments",
            {**draft, "kind": "TuitionRefund", "amount": 80000, "operationId": str(uuid4()), "reference": f"QA:RECEIPT-{receipt}"})["id"]
        finance.put(f"/finance/payments/{receipt}", {"amount": 1}, expected=404)
        version = finance.get(f"/finance/{enrollment}")["version"]
        change = finance.post(f"/v3/finance/receivables/{enrollment}/adjustments",
            {"version": version, "operationId": str(uuid4()), "amount": -50000, "reasonRef": "QA:DECISION-01"})["id"]
        assert change > 0
        items = {row["id"]: row for row in finance.get(f"/finance/{enrollment}")["payments"]}
        assert items[receipt] == original and items[refund]["reference"] == f"QA:RECEIPT-{receipt}" and len(items) == 2
        totals = finance.get(f"/v3/enrollments/{enrollment}/receivable")
        assert totals["signedBalance"] == 330000 and totals["tuitionNet"] == 120000 and totals["adjustment"] == -50000
        assert any(row["actorId"] == finance_id and row["action"] == "AdjustReceivable"
            for row in client.get(f"/v3/audit?scope=Enrollment&recordId={enrollment}")["rows"])
    print("QA-F04 PASS: cancellation creates reconciliation only; finance records a manual referenced refund and adjustment without rewriting receipts")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-v3-followup-") as tmp, patch.dict(os.environ, {
        "V3__Enabled": "true", "V3__Modules__Operations": "true", "V3__Modules__Finance": "true",
        "V3__Modules__Documents": "true", "OfficeAutomation__Enabled": "false",
    }):
        operations = Path(tmp) / "operations"
        pricing = Path(tmp) / "pricing"
        refunds = Path(tmp) / "refunds"
        operations.mkdir()
        pricing.mkdir()
        refunds.mkdir()
        automation_checks(operations)
        effective_version_checks(pricing)
        cancellation_finance_checks(refunds)
