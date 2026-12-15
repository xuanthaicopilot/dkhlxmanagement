"""Verify projected Lead lifecycle, privacy, and linked-work distinction against isolated SQLite."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode

from windows_acceptance import api, server


def user(name):
    client = api.Client()
    client.login(name)
    return client


def main():
    admin = user("admin")
    advisor_id = admin.post("/admin/users", {"username":"timeline_owner", "displayName":"Tư vấn QA",
        "role":"Advisor", "password":api.PASS})["id"]
    admin.post("/admin/users", {"username":"timeline_peer", "displayName":"Tư vấn khác",
        "role":"Advisor", "password":api.PASS})
    owner = user("timeline_owner")
    peer = user("timeline_peer")
    p = admin.post("/leads", {"name":"QA lifecycle","phone":"0900000217","source":"Website","service":"A1",
        "ownerId":advisor_id,"notes":"synthetic initial note"})
    path = f"/leads/{p['id']}"
    p2 = peer.post("/leads", {"name":"QA sibling","phone":"0900000218","source":"Website","service":"A1"})
    peer.get(path+"/interactions",expected=404)
    link = admin.post("/leads",{"contactId":p["contactId"],"source":"Website","service":"A","notes":"other owner only"})
    peer.get(f"/contacts/{p['contactId']}/interactions",expected=404)
    values = {"source":"Website","service":"A1","status":"Consulting","notes":"synthetic changed notes",
        "version":owner.get(path)["version"]}
    owner.put(path,values)
    owner.put(path,{**values,"status":"New"},expected=409)
    owner.put(path,{**values,"status":"New","version":owner.get(path)["version"]})
    owner.put(path,{**values,"status":"New","version":owner.get(path)["version"]})
    due = (datetime.now(timezone.utc)+timedelta(days=1)).isoformat()
    owner.post("/activities",{"leadId":p["id"],"title":"Gọi lại khách QA", "kind":"Call","dueAt":due})
    rows = owner.get(path+"/interactions?source=LeadEvent")
    assert len(rows)==5, rows
    assert {r["detail"] for r in rows} == {"New → Consulting","Consulting → New","Tạo Lead","Cập nhật ghi chú tư vấn"}, rows
    assert next(r for r in rows if r["detail"]=="New → Consulting")["actorName"]=="Tư vấn QA",rows
    assert owner.get(path+"/interactions?"+urlencode({"source":"LeadEvent","from":due}))==[]
    assert len(owner.get(f"/contacts/{p['contactId']}/interactions?source=LeadEvent"))==5, (link,p2)
    assert any("Gọi lại khách QA" in r["detail"] for r in owner.get(path+"/interactions?source=Activity"))
    record=owner.get(path)
    assert record["followUpAt"] is None and record["nextLinkedFollowUpAt"] is not None
    print("PASS: scoped create, audit status both directions, note markers, actor, no stale/no-op event, filter, work and canonical date distinction.")


if __name__=="__main__":
    with TemporaryDirectory(prefix="dkhlx-lead-timeline-") as temp, server(Path(temp)):
        main()
