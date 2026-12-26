"""Validate the pilot split and annotated spans, optionally against upstream."""

import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from urllib.request import urlopen

DATA = Path(__file__).parent / "datasets"


def validate(fetch: bool):
    manifest = json.loads((DATA / "manifest.json").read_text(encoding="utf8"))
    questions = [
        json.loads(line)
        for line in (DATA / "questions.jsonl").read_text(encoding="utf8").splitlines()
    ]
    repos = {r["repository"]: r for r in manifest["repositories"]}
    assert len(repos) == len({r["id"] for r in repos.values()}) == 6
    for language in ("Python", "TypeScript", "JavaScript"):
        assert sorted(r["split"] for r in repos.values() if r["lang"] == language) == [
            "dev",
            "test",
        ]
    for repo in repos.values():
        assert repo["head"] != repo["base"]
        assert all(re.fullmatch("[0-9a-f]{40}", repo[key]) for key in ("head", "base"))

    files = {}
    for name, records in manifest["verifiedFiles"].items():
        assert repos[name]["split"] == "dev"
        for f in records:
            path, rev = f["path"], f["revision"]
            key = name, rev, path
            assert key not in files and re.fullmatch("[a-f0-9]{64}", f["sha256"])
            files[key] = None
            if fetch:
                url = f"https://raw.githubusercontent.com/{name}/{repos[name][rev]}/{path}"
                with urlopen(url, timeout=30) as response:
                    content = response.read(2_000_000)
                assert hashlib.sha256(content).hexdigest() == f["sha256"], key
                files[key] = content.decode("utf-8").splitlines()
    assert len(questions) == len({q["id"] for q in questions}) == 40
    expected = {
        "definition": 3,
        "behavior": 3,
        "flow": 3,
        "architecture": 2,
        "debug": 2,
        "impact": 2,
        "documentation": 1,
        "tests": 2,
        "negative": 2,
    }
    assert {q["repository"] for q in questions} == set(manifest["verifiedFiles"])
    for name in manifest["verifiedFiles"]:
        assert (
            Counter(q["task"] for q in questions if q["repository"] == name) == expected
        )
    for q in questions:
        assert repos[q["repository"]]["split"] == "dev"
        assert q["question"] and q["reference"]
        assert bool(q["gold"]) == q["answerable"] == (q["task"] != "negative")
        for span in q["gold"]:
            lines = files[q["repository"], span["revision"], span["path"]]
            assert span["grade"] in (1, 2, 3) and span["group"] > 0
            start, end = span["start"], span["end"]
            assert 1 <= start <= end
            if fetch:
                assert end <= len(lines) and any(lines[start - 1 : end]), q["id"]
    print(
        f"{len(repos)} repositories, {len(questions)} questions, "
        f"{sum(len(q['gold']) for q in questions)} gold spans OK. Verified upstream: {fetch}"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--fetch", action="store_true", help="verify against immutable GitHub files"
    )
    validate(parser.parse_args().fetch)
