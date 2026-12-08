"""Run the real Windows one-click launcher from a disposable project checkout."""

import os
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

import smoke_api as api
import windows_acceptance as qa
from operations_migration import checkpoint


def check(root):
    for name in ("src", "connector", "live-worker", "docs"):
        shutil.copytree(api.ROOT / name, root / name, ignore=shutil.ignore_patterns("bin", "obj", "node_modules", "__pycache__"))
    for name in ("Run-Local.cmd", "Run-Local.ps1", "Start-Live.cmd"):
        shutil.copy2(api.ROOT / name, root / name)

    with socket.socket() as port:
        port.bind(("127.0.0.1", 5085))
    app = ["dotnet", os.environ["DKHLX_V3_TEST_DLL"]]
    settings = {"Live__Mode": "Disabled", "V3__Enabled": "false"}
    no_password = {**os.environ, **settings, "DataDir": str(root / "no-password"),
                   "DOTNET_ENVIRONMENT": "Development", "ASPNETCORE_ENVIRONMENT": "Development", "Bootstrap__Password": ""}
    without_password = subprocess.run(app, cwd=qa.WEB, env=no_password, capture_output=True, timeout=45)
    assert without_password.returncode == 23 and b"Set Bootstrap__Password" in without_password.stderr
    print("QA-R01 supplementary PASS: a fresh DB cannot start with a default password")
    with patch.object(qa, "APP", app), patch.dict(os.environ, settings), qa.server(root):
        client = api.Client()
        client.login("admin")
        lead = client.post("/leads", {"name": "QA one click", "phone": "0900000001", "source": "QA", "service": "A1"})
    checkpoint(root / "data" / "dkhlx.db")
    (root / "data").rename(root / "local-data")

    runtime_env = {**os.environ, **settings, "Bootstrap__Password": ""}
    endpoint = "http://127.0.0.1:5085"
    with (root / "launcher.log").open("wb") as log:
        process = subprocess.Popen(["cmd.exe", "/d", "/c", "Run-Local.cmd"], cwd=root, env=runtime_env,
            stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    break
                try:
                    with urllib.request.urlopen(endpoint + "/health", timeout=1) as response:
                        if response.status == 200:
                            break
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(0.3)
            with patch.object(api, "BASE", endpoint):
                client = api.Client()
                client.login("admin")
                assert client.get(f"/leads/{lead['id']}")["contact"]["name"] == "QA one click"
                assert client.get("/v3/features")["modules"] == []
        except Exception:
            print((root / "launcher.log").read_text(encoding="utf-8", errors="replace")[-2500:])
            raise
        finally:
            if process.poll() is None:
                subprocess.run(["taskkill.exe", "/PID", str(process.pid), "/T", "/F"], capture_output=True, check=False)
                process.wait(timeout=20)
    print("QA-R07 PASS: actual Run-Local.cmd starts a loopback development host, logs in and opens the disposable record")


if __name__ == "__main__":
    if os.name != "nt":
        raise SystemExit("BLOCKED: this test needs a Windows host.")
    with tempfile.TemporaryDirectory(prefix="dkhlx-v3-launcher-") as tmp:
        check(Path(tmp))
