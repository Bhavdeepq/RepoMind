"""Bounded planning and evidence review. Never execute generated code."""

import ast
import re

from sqlalchemy import text

from repomind.ingest.index import OWNER_SCOPE, local_db
from repomind.retrieval.claims import assess

ROUTES = (
    ("calls", r"\b(calls?|callers?|callees?)\b"),
    ("tests", r"\b(?:write|draft|generate|create)\b.{0,35}\btests?\b"),
    ("docs", r"\b(?:write|draft|generate|create)\b.{0,35}\b(?:docs|documentation|readme)\b"),
    ("impact", r"\b(?:impact|affected|depends on|imports|breaks if)\b"),
    ("debug", r"\b(?:debug|exception|crash|traceback|fails|stack trace)\b"),
)


def decompose(query):
    """Produce at most three distinct retrieval questions."""
    pieces = re.split(r"\s+(?:and then|and also|as well as)\s+", query, flags=re.I)
    return list(dict.fromkeys(p.strip() for p in pieces if p.strip()))[:3]


def plan(query, mode):
    if mode != "auto":
        return mode
    return next((route for route, pattern in ROUTES if re.search(pattern, query, re.I)), "explain")


def review(engine, owner, job, task, result):
    refs = result.get("results", []) + result.get("edges", [])
    with local_db(engine, owner) as db:
        sha = db.scalar(
            text(f"SELECT sha FROM public_runs WHERE id=:id AND state='ready' AND {OWNER_SCOPE}"),
            {"id": job},
        )
        if not sha:
            return False
        if refs:
            sources = {
                str(row.id): row
                for row in db.execute(
                    text("""
                SELECT id,path,digest,source FROM public_sources
                WHERE run_id=:id AND id=ANY(:files)"""),
                    {"id": job, "files": [r["file"] for r in refs]},
                )
            }
            for ref in refs:
                row = sources.get(str(ref["file"]))
                if (
                    not row
                    or row.digest != ref["digest"]
                    or row.path != ref["path"]
                    or sha != ref["sha"]
                ):
                    return False
                lines = row.source.split("\n")
                start, end = ref["start"], ref["end"]
                if not 1 <= start <= end <= len(lines):
                    return False
                excerpt = "\n".join(lines[start - 1 : end])
                if ref.get("target"):
                    valid = ref["snippet"].strip() in excerpt
                else:
                    valid = (excerpt + "\n").startswith(ref["snippet"])
                if not valid:
                    return False
    if result.get("outputTokens") or (result.get("provider") == "backup" and task != "explain"):
        try:
            result["assessment"] = assess(result)
        except Exception:
            result["assessment"] = "Semantic check failed. Review the draft manually."
        draft = result["draft"]
        if any(
            int(index) > len(result["results"]) or int(index) == 0
            for index in re.findall(r"\[(\d{1,5})\]", draft)
        ):
            result["draft"] = "Draft withheld because it referenced an unknown source."
        if task == "tests":
            for code in re.findall(r"```(?:python|py)\s*\n(.*?)```", draft, re.S):
                try:
                    ast.parse(code)
                except (ValueError, SyntaxError):
                    result["draft"] = (
                        "Draft failed Python syntax validation. Check the source before retrying."
                    )
                    break
    result["steps"] = [
        "plan",
        *[i["role"] for i in result.get("investigators", [])],
        "retrieve",
        "trace" if result.get("edges") else "select",
        result.get("provider", "direct"),
        "check source",
    ]
    result["verifiedRefs"] = len({r["evidenceId"] for r in refs})
    return True
