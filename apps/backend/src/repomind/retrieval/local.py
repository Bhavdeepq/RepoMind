"""One local model process. No workspace credentials or outbound model requests."""

import atexit
import json
import os
import subprocess
from pathlib import Path
from threading import Lock, Timer

_PARENTS = Path(__file__).resolve().parents
ROOT = _PARENTS[min(5, len(_PARENTS) - 1)]
FOLDER = ROOT / "services" / "inference"
PYTHON = FOLDER / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
lock = Lock()
process = None


@atexit.register
def shutdown():
    global process
    if process and process.poll() is None:
        process.kill()
        process.wait()
    process = None


def infer(payload):
    global process
    if not lock.acquire(timeout=2):
        raise RuntimeError("busy")
    try:
        if not process or process.poll() is not None:
            env = {
                k: os.environ[k]
                for k in ("SYSTEMROOT", "WINDIR", "TMP", "TEMP", "PATH", "USERPROFILE", "HOME")
                if k in os.environ
            }
            env.update(
                HF_HOME=str(ROOT / ".local" / "hf"),
                HF_HUB_OFFLINE="1",
                HF_HUB_DISABLE_TELEMETRY="1",
                HF_HUB_DISABLE_PROGRESS_BARS="1",
                TOKENIZERS_PARALLELISM="false",
            )
            process = subprocess.Popen(
                [str(PYTHON), "-u", str(FOLDER / "answer.py")],
                env=env,
                cwd=FOLDER,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
        timer = Timer(120, process.kill)
        timer.start()
        try:
            process.stdin.write(json.dumps(payload).encode() + b"\n")
            process.stdin.flush()
            reply = json.loads(process.stdout.readline(65536))
            if "error" in reply:
                raise RuntimeError(reply["error"])
            return reply
        finally:
            timer.cancel()
    except Exception:
        shutdown()
        raise
    finally:
        lock.release()
