import json
import os
import subprocess
import sys
from pathlib import Path

from repomind.ingest.github import Rejected


def parse_batch(batch):
    """One bounded parser process per batch. No grant, DB password or repository paths."""
    process = subprocess.run(
        [sys.executable, "-I", "-B", str(Path(__file__).with_name("structure.py"))],
        cwd=Path(__file__).resolve().parent,
        input=b"".join(json.dumps(item).encode() + b"\n" for item in batch),
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=25,
        check=True,
        env={k: os.environ[k] for k in ("SystemRoot", "WINDIR", "TEMP", "TMP") if k in os.environ},
    )
    output = [json.loads(line) for line in process.stdout.splitlines()]
    if len(output) != len(batch):
        raise Rejected("Incomplete parse batch.")
    return output
