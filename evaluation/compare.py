"""Local retrieval comparison on pinned development heads, no generative calls."""

import json
from math import ceil
from time import monotonic

from local import ROOT, read


def main():
    manifest = json.loads((ROOT / "datasets/manifest.json").read_text())
    heads = {
        r["repository"]: r["head"]
        for r in manifest["repositories"]
        if r["split"] == "dev"
    }
    jobs = read()
    modes = ("lexical", "dense", "hybrid")
    results = {mode: [] for mode in modes}
    for line in (ROOT / "datasets/questions.jsonl").read_text().splitlines():
        q = json.loads(line)
        if not q["answerable"] or any(s["revision"] != "head" for s in q["gold"]):
            continue
        name = q["repository"]
        job = next(
            j
            for j in jobs
            if j["repository"] == name
            and j["sha"] == heads[name]
            and j["state"] == "ready"
        )
        for mode in modes:
            start = monotonic()
            response = read(
                "/" + job["id"] + "/search",
                {"query": q["question"], "topK": 5, "mode": mode},
            )
            assert response["method"] == mode
            rank = next(
                (
                    i
                    for i, h in enumerate(response["results"], 1)
                    if any(
                        h["sha"] == heads[name]
                        and h["path"] == s["path"]
                        and h["start"] <= s["end"]
                        and h["end"] >= s["start"]
                        for s in q["gold"]
                    )
                ),
                0,
            )
            results[mode].append(
                {
                    "case": q["id"],
                    "rank": rank,
                    "ms": round(1000 * (monotonic() - start)),
                }
            )
    summary = {}
    for mode, rows in results.items():
        n = len(rows)
        summary[mode] = {
            "eligible": n,
            "hitsAt5": sum(r["rank"] > 0 for r in rows),
            "mrrAt5": round(sum(1 / r["rank"] for r in rows if r["rank"]) / n, 4),
            "p95ms": sorted(r["ms"] for r in rows)[ceil(n * 0.95) - 1],
        }
    print(summary)
    (ROOT / "comparison.json").write_text(
        json.dumps({"summary": summary, "cases": results}, indent=2) + "\n",
        encoding="utf8",
    )


if __name__ == "__main__":
    main()
