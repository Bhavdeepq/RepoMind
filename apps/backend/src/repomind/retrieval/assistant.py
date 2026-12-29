"""Revision-scoped retrieval, import traversal and local task routing."""

import asyncio
import hashlib
import json
import posixpath
import re
import time
from typing import Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text

from repomind.ingest.index import local_db
from repomind.retrieval.agents import coordinate
from repomind.retrieval.lexical import Search, outside_revision, search
from repomind.retrieval.local import infer
from repomind.retrieval.providers import generate
from repomind.retrieval.symbols import evidence
from repomind.retrieval.workflow import decompose


class Question(BaseModel):
    query: str = Field(min_length=1, max_length=384, pattern=r"\S")
    previous: str = Field(default="", max_length=120)
    save: bool = False
    allow_external: bool = False
    mode: Literal["auto", "explain", "debug", "docs", "tests", "impact", "calls", "compare"] = (
        "explain"
    )
    base: UUID | None = None


def resolve(path, statement, paths):
    directory = posixpath.dirname(path)
    if path.endswith(".py"):
        match = re.match(r"(?:from|import)\s+([.\w]+)", statement)
        if not match:
            return None
        mod = match[1]
        level = len(mod) - len(mod.lstrip("."))
        stem = mod.lstrip(".").replace(".", "/")
        roots = (
            [posixpath.join(directory, "../" * (level - 1), stem)]
            if level
            else [stem, "src/" + stem]
        )
        names = [posixpath.normpath(r + s) for r in roots for s in (".py", "/__init__.py")]
    else:
        match = re.search(r"""['"](\.[^'"]+)['"]""", statement)
        if not match:
            return None
        stem = posixpath.normpath(posixpath.join(directory, match[1]))
        if stem in paths:
            return stem
        names = [
            stem.removesuffix(".js") + s
            for s in (".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.js")
        ]
    found = {name for name in names if name in paths}
    if not found and path.endswith(".py") and level == 0:
        # Repositories often place Python packages below a project-specific src
        # directory. Resolve only a unique suffix among indexed files.
        found = {path for path in paths for name in names if path.endswith("/" + name)}
    return next(iter(found)) if len(found) == 1 else None


def traverse(edges, root):
    """Bounded breadth first traversal. Keep inbound and outbound directions separate."""
    selected = []
    for inbound in (True, False):
        start, end = ("target", "path") if inbound else ("path", "target")
        visited = {root}
        frontier = {root}
        for depth in (1, 2):
            following = set()
            for edge in edges:
                node = edge[end]
                if edge[start] not in frontier or node in visited:
                    continue
                selected.append({**edge, "hops": depth, "direction": "in" if inbound else "out"})
                following.add(node)
                visited.add(node)
                if len(following) >= 5:
                    break
            frontier = following
    return selected


def graph(db, job, seed, repo):
    rows = db.execute(
        text("""SELECT id,path,digest,analysis->'imports' AS imports
        FROM public_sources WHERE run_id=:job ORDER BY path"""),
        {"job": job},
    ).all()
    paths = {r.path for r in rows}
    edges = []
    for row in rows:
        for item in row.imports:
            target = resolve(row.path, item["text"], paths)
            if target:
                line = item["line"]
                edges.append(
                    {
                        "file": row.id,
                        "path": row.path,
                        "start": line,
                        "end": line,
                        "snippet": item["text"].split("\n")[0],
                        "target": target,
                        "sha": seed["sha"],
                        "digest": row.digest,
                        "symbol": "",
                        "evidenceId": hashlib.sha256(
                            f"{job}:{row.id}:{line}:{target}".encode()
                        ).hexdigest(),
                        "url": f"https://github.com/{repo}/blob/{seed['sha']}/{quote(row.path)}#L{line}",
                    }
                )
    return traverse(edges, seed["path"])


def compare(db, job, base):
    rows = db.execute(
        text("""SELECT id,github_id,sha FROM public_runs
          WHERE id IN (:job,:base) AND state='ready' FOR SHARE"""),
        {"job": job, "base": base},
    ).all()
    if len(rows) != 2 or not rows[0].github_id or rows[0].github_id != rows[1].github_id:
        raise HTTPException(404, "Choose two revisions of the same repository.")
    delta = db.execute(
        text("""SELECT coalesce(a.path,b.path) AS path,
        CASE WHEN a.path IS NULL THEN 'added' WHEN b.path IS NULL THEN 'removed from index'
        ELSE 'modified' END AS change
        FROM (SELECT path,digest FROM public_sources WHERE run_id=:base) a
        FULL JOIN (SELECT path,digest FROM public_sources WHERE run_id=:job) b USING(path)
        WHERE a.digest IS DISTINCT FROM b.digest ORDER BY 1 LIMIT 101"""),
        {"base": base, "job": job},
    ).all()
    return {
        "draft": "Indexed files changed\n"
        + "\n".join(f"{r.change} · {r.path}" for r in delta[:100])
        + ("\nMore than 100 changes" if len(delta) > 100 else "")
        if delta
        else "No indexed files changed.",
        "results": [],
        "route": "digest comparison",
    }


def prepare(engine, owner, job, q):
    with local_db(engine, owner) as db:
        if q.mode == "compare":
            return compare(db, job, q.base), None
        previous = "" if outside_revision(q.previous) or outside_revision(q.query) else q.previous
        query = (previous + " " + q.query).strip()
        retrieval = search(db, job, Search(query=query, topK=10))
        if retrieval.get("reason") == "outside revision":
            return {
                "results": [],
                "draft": "This revision cannot establish live activity, past user actions or future decisions.",
                "route": "outside revision",
            }, None
        hits = retrieval["results"]
        if not hits:
            retrieval = search(db, job, Search(query=query, topK=10, mode="hybrid"))
            hits = retrieval["results"]
        if not hits and q.previous:
            hits = search(db, job, Search(query=q.query, topK=10, mode="hybrid"))["results"]
        if not hits:
            return {
                "results": [],
                "draft": "Insufficient source evidence.",
                "route": "no matches",
            }, None
        first = hits[0]
        symbol = first["symbol"]
        anchor = bool(symbol and symbol.casefold() in query.casefold())
        same = [h for h in hits if h["symbol"] == symbol]
        if (
            anchor
            and len(same) > 1
            and first["path"] not in query
            and q.mode in ("calls", "impact", "explain")
        ):
            return {
                "results": same,
                "route": "ambiguous symbol",
                "draft": f"Multiple declarations of {symbol}. Include the path and line, for example {first['path']}:{first['start']} {symbol}.",
            }, None
        if (
            anchor
            and q.mode == "explain"
            and re.search(r"\b(where|location|locate)\b", q.query, re.I)
        ):
            return {
                "results": [first],
                "draft": f"{symbol} is declared in {first['path']} at line {first['start']}.",
                "route": "symbol lookup",
            }, None
        repo = db.scalar(text("SELECT repository FROM public_runs WHERE id=:job"), {"job": job})
        edges = graph(db, job, first, repo)
        calls = evidence(db, job, first, repo, resolve) if symbol else []
        if q.mode == "calls":
            lines = [
                f"{e['hops']} hop(s) · {e['path']} · {e['symbol']} → {e['target']}" for e in calls
            ]
            return {
                "results": [first],
                "edges": calls,
                "route": "Symbol graph",
                "draft": f"Static call candidates for {symbol or first['path']}\n"
                + ("\n".join(lines) or "No unambiguous calls resolved. Try a qualified symbol."),
            }, None
        if q.mode == "impact":
            incoming = [
                f"{edge['hops']} hop(s) · {edge['path']} → {edge['target']}"
                for edge in edges
                if edge["direction"] == "in"
            ]
            draft = (
                f"Possible impact through imports of {first['path']}\n"
                + ("\n".join(dict.fromkeys(incoming)) or "None resolved.")
                + "\nImports indicate possible impact only."
            )
            return {
                "draft": draft,
                "route": "Static import graph",
                "results": [first],
                "edges": calls + edges,
            }, None
        # Reserve a slot for a second-hop link when one exists.
        second = next((e for e in edges if e["hops"] == 2), None)
        links = edges[:2] + ([second] if second and second not in edges[:2] else edges[2:3])
    candidates, investigators = coordinate(
        engine, owner, job, decompose(query) or [query], q.mode, hits
    )
    if candidates:
        candidates += calls[:2] + links[: max(1, 3 - len(calls))]
        docs = [f"{h['path']} L{h['start']} {h['symbol']} {h['snippet']}" for h in candidates]
        return {
            "results": candidates,
            "investigators": investigators,
            "retrieval": retrieval["method"],
            "edges": calls + edges,
            "route": "BM25 + imports + Qwen embeddings + BGE + Qwen Coder",
        }, dict(query=query, docs=docs, mode=q.mode, anchor=anchor, allow_external=q.allow_external)


def complete(data, payload):
    if payload is None:
        return data
    try:
        provider, reply = generate(infer, payload, len(data["results"]))
        order = reply.pop("order")
        if not order or any(type(i) is not int or not 0 <= i < len(data["results"]) for i in order):
            raise ValueError
        chosen = [data["results"][i] for i in order]
        seed = chosen[0]
        if payload["mode"] == "explain":
            label = seed["symbol"] or seed["path"]
            reply["draft"] = (
                f"{label} · {seed['path']} L{seed['start']} [1]\n" + seed["snippet"].rstrip()
            )
            data["route"] = "Source excerpt · BM25 + Qwen + BGE"
        elif reply.get("truncated"):
            reply["draft"] += "\n[Draft cut off at the local token limit.]"
        if provider == "backup":
            data["route"] = "backup completion"
        return {**data, **reply, "results": chosen, "provider": provider}
    except (OSError, ValueError, RuntimeError, KeyError):
        return {
            **data,
            "route": "source fallback",
            "provider": "extractive",
            "draft": "Local model unavailable. Source excerpt [1]\n"
            + data["results"][0]["snippet"],
        }


async def stream(data, payload, record=None):
    start = time.monotonic()
    yield 'event: progress\ndata: {"stage":"retrieved"}\n\n'
    task = asyncio.create_task(asyncio.to_thread(complete, data, payload))
    while not task.done():
        if not (await asyncio.wait([task], timeout=5))[0]:
            yield ": working\n\n"
    result = task.result()
    result["inferenceMs"] = round((time.monotonic() - start) * 1000)
    if record:
        await asyncio.to_thread(record, result)
    yield "event: answer\ndata: " + json.dumps(result, default=str) + "\n\n"
