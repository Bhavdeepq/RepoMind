"""Phase 4 pilot. Score lexical evidence overlap on annotated public heads."""

import json
from pathlib import Path
from time import monotonic
from urllib.request import Request, urlopen

ROOT = Path(__file__).parent
URL = "http://127.0.0.1:8000/api/v1/public/indexes"


def read(path="", body=None):
    req = Request(
        URL + path,
        data=json.dumps(body).encode() if body else None,
        headers={
            "Origin": "http://127.0.0.1:3000",
            "X-RepoMind-Local": "1",
            "Content-Type": "application/json",
        },
    )
    with urlopen(req, timeout=60) as response:
        return json.load(response)


def main():
    manifest = json.loads((ROOT / "datasets/manifest.json").read_text())
    heads = {
        r["repository"]: r["head"]
        for r in manifest["repositories"]
        if r["split"] == "dev"
    }
    jobs = read()
    cases = []
    for line in (ROOT / "datasets/questions.jsonl").read_text().splitlines():
        q = json.loads(line)
        if not q["answerable"] or any(s["revision"] != "head" for s in q["gold"]):
            continue
        name = q["repository"]
        job = next(
            (
                j
                for j in jobs
                if j["state"] == "ready"
                and j["repository"] == name
                and j["sha"] == heads[name]
            ),
            None,
        )
        if not job:
            raise RuntimeError("Index the pinned head for " + name)
        start = monotonic()
        hits = read("/" + job["id"] + "/search", {"query": q["question"], "topK": 5})[
            "results"
        ]
        found = any(
            h["path"] == s["path"] and h["start"] <= s["end"] and h["end"] >= s["start"]
            for h in hits
            for s in q["gold"]
        )
        cases.append(
            {"id": q["id"], "hit": found, "ms": round(1000 * (monotonic() - start))}
        )
    report = {
        "method": "BM25 with symbol anchors, any gold line overlap at 5",
        "hits": sum(c["hit"] for c in cases),
        "eligible": len(cases),
        "cases": cases,
    }
    print(report["hits"], "of", len(cases))
    (ROOT / "pilot-results.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
