"""Deterministic mechanical lookup checks. Separate from annotated quality judgments."""

import json
import random

from local import ROOT, read


def main():
    jobs = read()
    report = []
    for repo in json.loads((ROOT / "datasets/manifest.json").read_text())[
        "repositories"
    ]:
        if repo["split"] != "dev":
            continue
        job = next(
            j
            for j in jobs
            if j["repository"] == repo["repository"]
            and j["sha"] == repo["head"]
            and j["state"] == "ready"
        )
        base = "/" + job["id"]
        files = read(base + "/files")
        metrics = read(base + "/metrics")
        assert metrics["vectors"] == job["summary"]["chunks"] > 0
        cases = []
        for f in sorted(files, key=lambda r: -r["symbols"])[:12]:
            item = read(base + "/files/" + f["id"])
            for s in item["analysis"]["symbols"]:
                if len(s["name"]) >= 5 and s["name"].isascii():
                    cases.append((s["name"], item["path"], s["start"]))
        rng = random.Random(42)
        results = []
        for symbol, path, line in rng.sample(cases, 40):
            response = read(
                base + "/search", {"query": symbol, "mode": "lexical", "topK": 5}
            )
            hits = response["results"]
            assert all(
                h["sha"] == repo["head"] and h["start"] <= h["end"] for h in hits
            )
            found = any(
                h["path"] == path and h["start"] <= line <= h["end"] for h in hits
            )
            results.append(found)
        report.append(
            {
                "repository": repo["repository"],
                "head": repo["head"],
                "vectors": metrics["vectors"],
                "generatedLookups": len(results),
                "expectedLocationInTop5": sum(results),
            }
        )
        print(report[-1], flush=True)
    (ROOT / "release-checks.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
