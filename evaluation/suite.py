"""Evaluate all annotated development cases, retaining misses and negative results."""

import json

from local import ROOT, read


def run():
    manifest = json.loads((ROOT / "datasets/manifest.json").read_text())
    repos = {
        r["repository"]: r for r in manifest["repositories"] if r["split"] == "dev"
    }
    jobs = read()
    cases = []
    for line in (ROOT / "datasets/questions.jsonl").read_text().splitlines():
        q = json.loads(line)
        repo = repos[q["repository"]]
        spans = q["gold"]
        groups = {s["group"] for s in spans}
        found = set()
        count = 0
        for rev in sorted({s["revision"] for s in spans} or {"head"}):
            job = next(
                j
                for j in jobs
                if j["repository"] == repo["repository"]
                and j["sha"] == repo[rev]
                and j["state"] == "ready"
            )
            hits = read(
                "/" + job["id"] + "/search",
                {"query": q["question"], "topK": 5, "mode": "lexical"},
            )["results"]
            count += len(hits)
            for hit in hits:
                assert hit["sha"] == repo[rev]
                for s in spans:
                    if (
                        s["revision"] == rev
                        and hit["path"] == s["path"]
                        and hit["start"] <= s["end"]
                        and hit["end"] >= s["start"]
                    ):
                        found.add(s["group"])
        cases.append(
            {
                "id": q["id"],
                "required": len(groups),
                "covered": len(found),
                "candidates": count,
            }
        )
    answerable = [c for c in cases if c["required"]]
    negative = [c for c in cases if not c["required"]]
    summary = {
        "questions": len(cases),
        "answerable": len(answerable),
        "anyGroup": sum(bool(c["covered"]) for c in answerable),
        "allGroups": sum(c["required"] == c["covered"] for c in answerable),
        "negativeControls": len(negative),
        "negativesReturningCandidates": sum(c["candidates"] > 0 for c in negative),
    }
    print(summary)
    (ROOT / "suite-results.json").write_text(
        json.dumps({"summary": summary, "cases": cases}, indent=2) + "\n",
        encoding="utf8",
    )


if __name__ == "__main__":
    run()
