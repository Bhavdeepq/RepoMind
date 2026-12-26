"""Read-only agents with separate scope transactions and bounded tool budgets."""

from concurrent.futures import ThreadPoolExecutor

from repomind.ingest.index import local_db
from repomind.retrieval.lexical import Search, search

POOL = ThreadPoolExecutor(max_workers=3, thread_name_prefix="investigate")


def investigate(engine, owner, job, question, role):
    with local_db(engine, owner) as db:
        mode = "hybrid" if role == "semantic" else "lexical"
        items = search(db, job, Search(query=question, topK=10, mode=mode))["results"]
        if role == "tests":
            items = [h for h in items if any(t in h["path"].lower() for t in ("test", "spec"))]
        elif role == "implementation":
            items.sort(key=lambda h: ("test" in h["path"].lower(), not h["symbol"]))
        if not items and role == "implementation":
            items = search(db, job, Search(query=question, mode="hybrid", topK=3))["results"]
        return items


def coordinate(engine, owner, job, questions, task, hits):
    work = [("implementation", q) for q in questions]
    work.append(("semantic", questions[0]))
    if task in ("debug", "tests"):
        work.append(("tests", "test " + questions[0][:500]))
    futures = [POOL.submit(investigate, engine, owner, job, q, role) for role, q in work]
    pool = {hits[0]["evidenceId"]: hits[0]}
    trace = []
    for (role, _), future in zip(work, futures, strict=True):
        findings = future.result()
        trace.append({"role": role, "matches": len(findings)})
        for finding in findings:
            if finding["evidenceId"] not in pool:
                pool[finding["evidenceId"]] = finding
                break
    for hit in hits:
        pool.setdefault(hit["evidenceId"], hit)
    return list(pool.values())[:6], trace
