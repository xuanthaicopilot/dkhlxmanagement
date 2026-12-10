"""Exercise the Lead Intelligence browser flow with a disposable database and synthetic audio."""
import io
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from contextlib import closing
from unittest.mock import patch
import wave

from playwright.sync_api import expect, sync_playwright
import windows_acceptance as qa


def run(root):
    real_sample = os.environ.get("DKHLX_QA_MP4")
    settings = {
        "LIVE_REPLAY_IMPORT_ENABLED": "true",
        "TRANSCRIPTION_ENABLED": "true",
        "Transcription__Fixture": "false" if real_sample else "true",
        "CONVERSATION_MATCHING_ENABLED": "true",
        "AI_TAGGING_ENABLED": "true",
        "LEAD_SCORING_ENABLED": "true",
        "Logging__EventLog__LogLevel__Default": "None",
    }
    with patch.dict(os.environ, settings):
        with qa.server(root) as env:
            pass
        with closing(sqlite3.connect(root / "data" / "dkhlx.db")) as db:
            db.executescript("""
                INSERT INTO LiveChannels(Id,ChannelExternalId,Username,DisplayName,Enabled)
                VALUES (1,'qa-replay','qa_replay','Kênh thử',0);
                INSERT INTO LiveSessions(Id,LiveChannelId,ExternalRoomId,StartedAt,EndedAt)
                VALUES (1,1,'qa-replay','2026-01-01 00:00:00',NULL);
                PRAGMA wal_checkpoint(TRUNCATE);
            """)
        qa.backup_command(env, "migrate-live-replay", root / "before.db", "--confirm-offline")
        with qa.server(root), sync_playwright() as pw:
            binary=os.environ.get("DKHLX_CHROMIUM")
            browser = pw.chromium.launch(executable_path=binary) if binary else pw.chromium.launch(channel="msedge")
            page = browser.new_page(viewport={"width": 390, "height": 844})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(qa.api.BASE + "/Login")
            page.get_by_label("Tên đăng nhập").fill("admin")
            page.get_by_label("Mật khẩu").fill(qa.api.PASS)
            page.get_by_role("button", name="Đăng nhập", exact=True).click()
            page.goto(qa.api.BASE + "/#/live/1")
            expect(page.get_by_role("heading", name="Phiên qa-replay")).to_be_visible()
            page.get_by_role("button",name="Xác nhận phiên đã kết thúc").click()
            dialog=page.get_by_role("dialog")
            dialog.get_by_label("Nhập lại Room ID: qa-replay").fill("qa-replay")
            dialog.get_by_label("Thời điểm kết thúc").fill("2026-01-02T12:00")
            dialog.get_by_label("Căn cứ xác nhận").fill("Fixture: operator confirmed original replay")
            dialog.get_by_role("button",name="Ghi nhận kết thúc").click()
            expect(dialog).not_to_be_visible()
            fixture = io.BytesIO()
            with wave.open(fixture, "wb") as wav:
                wav.setparams((1, 2, 8_000, 0, "NONE", "not compressed"))
                wav.writeframes(bytes(16_000))
            page.locator('input[type="file"]').set_input_files(real_sample or
                {"name": "synthetic.wav", "mimeType": "audio/wav", "buffer": fixture.getvalue()})
            page.get_by_role("button", name="Nhập bản ghi", exact=True).click()
            queue = page.get_by_role("button", name="Chuyển giọng nói #1")
            expect(queue).to_be_visible()
            started = time.monotonic()
            queue.click()
            expect(page.get_by_role("heading", name="Xử lý bản ghi")).to_be_visible()
            for _ in range(100):
                jobs = page.request.get(qa.api.BASE + "/api/live/sessions/1/transcription").json()["jobs"]
                if any(job["status"] == "COMPLETED" for job in jobs):
                    break
                time.sleep(0.2)
            else:
                raise AssertionError("Job did not complete: " + str(jobs))
            page.get_by_role("button", name="Làm mới", exact=True).click()
            page.get_by_role("button", name="Xem transcript", exact=True).click()
            if real_sample:
                expect(page.get_by_text("bình đẳng", exact=False).first).to_be_visible()
            else:
                expect(page.get_by_text("Học bằng A1", exact=True)).to_be_visible()
            page.get_by_role("button", name="Đối chiếu bình luận", exact=True).first.click()
            expect(page.get_by_role("heading", name="Đối chiếu lời tư vấn")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            transcript_elapsed = time.monotonic() - started
            page.goto(qa.api.BASE + "/#/leads")
            page.get_by_role("button", name="Lead Intelligence", exact=True).click()
            expect(page.get_by_role("heading", name="Lead Intelligence", exact=True)).to_be_visible()
            page.get_by_role("button", name="Lọc điểm Lead", exact=True).click()
            page.get_by_label("Phân loại", exact=True).select_option("HOT")
            page.get_by_role("button", name="Áp dụng", exact=True).click()
            expect(page.get_by_role("dialog")).not_to_be_visible()
            page.get_by_role("button", name="Chấm lại theo lô", exact=True).click()
            page.get_by_label("Mã Lead, cách nhau bằng dấu phẩy").fill("999999")
            page.get_by_role("button", name="Xem trước", exact=True).click()
            expect(page.get_by_text("#999999 · Không có dẫn chứng hợp lệ", exact=True)).to_be_visible()
            page.get_by_role("button", name="Hủy", exact=True).click()
            page.get_by_role("button", name="Xuất CSV theo bộ lọc", exact=True).click()
            expect(page.get_by_label("Lý do xuất dữ liệu")).to_be_visible()
            page.get_by_role("button", name="Hủy", exact=True).click()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors, errors
            mode = "MP4 with real Whisper" if real_sample else "WAV with fixture transcription"
            print(f"PASS Chromium {browser.version} at 390px: {mode}, transcript and conversation explorer in "
                  f"{transcript_elapsed:.2f}s from enqueue, then Lead Intelligence filter")
            browser.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dkhlx-intelligence-ui-") as folder:
        run(Path(folder))
