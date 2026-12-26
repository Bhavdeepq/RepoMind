"""Generation-scoped BM25 over original source spans. No external inference."""

import hashlib
import math
import re
from collections import Counter
from urllib.parse import quote

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text


class Search(BaseModel):
    query: str = Field(min_length=1, max_length=512, pattern=r"\S")
    topK: int = Field(default=8, ge=1, le=30)


def terms(value):
    for word in re.findall(r"\w+", value):
        yield word.casefold()
        parts = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", word).split("_")
        if len(parts) > 1:
            for part in parts:
                if part:
                    yield part.casefold()


def search(db, job, request):
    run = db.execute(
        text("SELECT repository,sha FROM public_runs WHERE id=:job AND state='ready' FOR SHARE"),
        {"job": job},
    ).first()
    if not run:
        raise HTTPException(404, "No published revision.")
    words = set(terms(request.query)) - set(
        "a an is the in where what how do does to of for this are defined".split()
    )
    if not words:
        return {"results": []}
    hits = []
    freq = Counter()
    count = length = 0
    rows = db.execute(
        text("""SELECT id,path,digest,source,analysis FROM public_sources
      WHERE run_id=:job ORDER BY path"""),
        {"job": job},
    ).yield_per(16)
    for row in rows:
        raw = row.source.encode()
        symbols = {s["start"]: s["name"] for s in row.analysis["symbols"]}
        for chunk in row.analysis["chunks"]:
            start, end = chunk["start"], chunk["end"]
            passage = raw[chunk["startByte"] : chunk["endByte"]].decode()
            name = symbols.get(start, "")
            tokens = Counter(terms(passage[:16000] + " " + name + " " + row.path))
            size = sum(tokens.values())
            length += size
            count += 1
            matches = {w: tokens[w] for w in words if w in tokens}
            if not matches:
                continue
            freq.update(matches.keys())
            exact = bool(name and name.casefold() in request.query.casefold().split())
            cite = {
                "file": row.id,
                "path": row.path,
                "start": start,
                "end": end,
                "symbol": name,
                "digest": row.digest,
                "sha": run.sha,
                "snippet": passage[:320],
                "evidenceId": hashlib.sha256(
                    f"{job}:{row.id}:{row.digest}:{start}:{end}".encode()
                ).hexdigest(),
                "url": f"https://github.com/{run.repository}/blob/{run.sha}/{quote(row.path)}#L{start}-L{end}",
            }
            hits.append((exact, matches, size, cite))

    def rank(hit):
        exact, matches, size, cite = hit
        score = sum(
            math.log(1 + (count - freq[w] + 0.5) / (freq[w] + 0.5))
            * tf
            * 2.2
            / (tf + 1.2 * (0.25 + 0.75 * size * count / max(length, 1)))
            for w, tf in matches.items()
        )
        declaration = cite["path"].endswith((".d.ts", ".d.cts", ".d.mts", ".pyi"))
        return exact, exact and not declaration, score

    hits.sort(key=rank, reverse=True)
    return {"results": [h[3] for h in hits[: request.topK]]}
