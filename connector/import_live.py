"""Forward an authorized JSON export to DKHLX. No TikTok login or third-party calls."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
from urllib import error, parse, request


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class ImportFailure(Exception):
    pass


def deliver(path, base, token, state, sandbox=False, sleep=time.sleep):
    target = parse.urlsplit(base)
    if not target.hostname or target.username or target.password or target.query or target.fragment or target.path not in ("", "/"):
        raise ValueError("Expected an HTTPS origin")
    local = target.hostname in ("127.0.0.1", "::1") and sandbox
    if target.scheme != "https" and not (target.scheme == "http" and local):
        raise ValueError("HTTPS required")
    if path.stat().st_size > 8 * 1024 * 1024:
        raise ValueError("Maximum file size 8 MiB")
    raw = path.read_bytes()
    data = json.loads(raw)
    events = data["events"]
    if not isinstance(events,list) or not events or len(events)>10000:
        raise ValueError("Expected 1-10000 events")
    # Keep progress only. Original authorized export stays with its owner.
    key = hashlib.sha256(base.encode()+b"\0"+token.partition(".")[0].encode()+b"\0"+raw).hexdigest()
    state.execute("CREATE TABLE IF NOT EXISTS Progress (Key TEXT PRIMARY KEY, Next INTEGER NOT NULL, State TEXT NOT NULL, Failures INTEGER NOT NULL)")
    state.execute("INSERT OR IGNORE INTO Progress VALUES (?,0,'Pending',0)", (key,))
    state.commit()
    index, status = state.execute("SELECT Next, State FROM Progress WHERE Key=?", (key,)).fetchone()
    if status == "Done":
        return index
    client = request.build_opener(NoRedirect(), request.ProxyHandler({}))

    def post(route, body):
        for attempt in range(6):
            req = request.Request(base.rstrip("/")+"/api/intake/live/"+route, data=json.dumps(body).encode(),
                headers={"Content-Type":"application/json", "Authorization":"Bearer "+token, "X-Request-Time":str(int(time.time()))})
            try:
                with client.open(req, timeout=20) as response:
                    return json.load(response)
            except (error.URLError,TimeoutError) as exc:
                code = getattr(exc,"code",0)
                retry = code in (0,408,429,500,502,503,504)
                state.execute("UPDATE Progress SET State=?, Failures=Failures+1 WHERE Key=?",
                              ("Retry" if retry and attempt<5 else "DeadLetter",key))
                state.commit()
                if not retry or attempt==5:
                    raise ImportFailure("Delivery stopped (HTTP "+str(code)+"). Re-run the same export after review.") from None
                sleep(min(30,2**attempt))
    session = post("sessions", {"externalRoomId":data["externalRoomId"], "startedAt":data["startedAt"]})["id"]
    while index < len(events):
        batch = events[index:index+100]
        result = post("interactions/batch",{"sessionId":session,"events":batch})
        if result["accepted"]+result["duplicates"]+result.get("ignored", 0) != len(batch):
            raise ImportFailure("Unexpected batch acknowledgement")
        index += len(batch)
        state.execute("UPDATE Progress SET Next=?, State='Pending' WHERE Key=?", (index,key))
        state.commit()
    if data.get("endedAt"):
        post("sessions/"+str(session)+"/end",{"endedAt":data["endedAt"]})
    state.execute("UPDATE Progress SET State='Done' WHERE Key=?", (key,))
    state.commit()
    return index


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file",type=Path)
    parser.add_argument("--state",type=Path,required=True,help="Local adapter checkpoint file")
    parser.add_argument("--sandbox-loopback",action="store_true")
    args=parser.parse_args()
    token=os.environ.get("DKHLX_CONNECTOR_TOKEN")
    if not token: raise ImportFailure("Configure DKHLX_CONNECTOR_TOKEN in runtime")
    conn=sqlite3.connect(args.state)
    try:
        count=deliver(args.file,os.environ["DKHLX_CONNECTOR_ORIGIN"],token,conn,args.sandbox_loopback)
        print("Acknowledged events:",count)
    finally: conn.close()


if __name__=="__main__":
    try: main()
    except (ImportFailure, ValueError, KeyError, OSError, sqlite3.Error) as exc:
        sys.exit(str(exc) if isinstance(exc,ImportFailure) else "Invalid configuration, export or checkpoint: "+type(exc).__name__)
