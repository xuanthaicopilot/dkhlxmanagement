"""Measure whisper.cpp CPU processing on 90-second chunks of licensed Vietnamese audio."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


def benchmark(args, minutes):
    with tempfile.TemporaryDirectory(prefix="dkhlx-bench-") as folder:
        root = Path(folder)
        wav = root / "audio.wav"
        subprocess.run([args.ffmpeg, "-nostdin", "-loglevel", "error", "-stream_loop", "-1",
                        "-i", args.audio, "-t", str(minutes * 60), "-threads", "1",
                        "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(wav)], check=True)
        started = time.monotonic()
        peak_rss_kib = 0
        cpu_seconds = 0
        text_segments = 0
        json_bytes = 0
        disk_bytes = wav.stat().st_size
        gnu_time = Path("/usr/bin/time")
        for start_ms in range(0, minutes * 60_000, 90_000):
            trial = root / "chunk"
            stats = root / "time.tsv"
            end_ms = min(minutes * 60_000, start_ms + 90_000)
            audio_start = max(0, start_ms - 2_000)
            audio_end = min(minutes * 60_000, end_ms + 2_000)
            chunk = trial.with_suffix(".wav")
            subprocess.run([args.ffmpeg, "-nostdin", "-loglevel", "error", "-y",
                            "-ss", str(audio_start / 1000), "-i", str(wav),
                            "-t", str((audio_end - audio_start) / 1000), "-threads", "1", str(chunk)], check=True)
            command = [args.whisper, "-m", args.model, "-l", "vi", "-t", "2", "-oj", "-of", str(trial),
                       "-f", str(chunk)]
            if args.vad:
                command += ["--vad", "-vm", args.vad]
            if gnu_time.exists():
                command = [str(gnu_time), "-f", "%U\t%S\t%M", "-o", str(stats), *command]
            subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            output = trial.with_suffix(".json")
            data = json.loads(output.read_text(encoding="utf-8"))
            assert data["result"]["language"] == "vi"
            assert data["model"]["multilingual"]
            text_segments += len(data["transcription"])
            json_bytes += output.stat().st_size
            output.unlink()
            if stats.exists():
                user, system, rss = stats.read_text().strip().split("\t")
                cpu_seconds += float(user) + float(system)
                peak_rss_kib = max(peak_rss_kib, int(rss))
        seconds = time.monotonic() - started
        print(json.dumps({"minutes": minutes, "processing_seconds": round(seconds, 2),
                          "real_time_factor": round(seconds / (minutes * 60), 4),
                          "cpu_seconds": round(cpu_seconds, 2) if peak_rss_kib else None,
                          "peak_rss_kib": peak_rss_kib or None, "input_bytes": disk_bytes,
                          "output_bytes": json_bytes, "raw_segments": text_segments}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audio", required=True, help="Licensed or synthetic Vietnamese audio")
    parser.add_argument("--model", required=True, help="Multilingual model file")
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--ffmpeg", default=shutil.which("ffmpeg"), required=not shutil.which("ffmpeg"))
    parser.add_argument("--whisper", default=shutil.which("whisper-cli"), required=not shutil.which("whisper-cli"))
    parser.add_argument("--vad")
    parser.add_argument("--minutes", nargs="+", type=int, choices=[1, 15, 30, 60], default=[15, 30, 60])
    arguments = parser.parse_args()
    with open(arguments.model, "rb") as binary:
        if hashlib.file_digest(binary, "sha256").hexdigest().lower() != arguments.sha256.lower():
            parser.error("Model SHA-256 does not match")
    for duration in arguments.minutes:
        benchmark(arguments, duration)
