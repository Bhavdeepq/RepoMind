"""Generation-scoped BM25 over original source spans. No external inference."""

import hashlib
import math
import re
from collections import Counter
from typing import Literal
from urllib.parse import quote

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text

from repomind.retrieval.vector import fuse, nearest


class Search(BaseModel):
    query: str = Field(min_length=1, max_length=512, pattern=r"\S")
    mode: Literal["lexical", "dense", "hybrid"] = "lexical"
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
    vectors = nearest(db, job, request.query) if request.mode != "lexical" else None
    if vectors is None and request.mode == "dense":
        raise HTTPException(409, "Build the vector index for this revision first.")
    semantic = {}
    identifiers = {s.strip("?!,.:;'\"()[]`") for s in request.query.casefold().split()}
    frames = {p.casefold(): int(n) for p, n in re.findall(r"([^\s:]+):(\d{1,8})\b", request.query)}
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
            if not matches and count - 1 not in (vectors or {}):
                continue
            freq.update(matches.keys())
            frame = frames.get(row.path.casefold(), 0)
            exact = (
                2 if start <= frame <= end else int(bool(name and name.casefold() in identifiers))
            )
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
            if vectors and count - 1 in vectors:
                semantic[count - 1] = cite
            if matches:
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
        return exact, cite["path"].casefold() in identifiers, exact and not declaration, score

    hits.sort(key=rank, reverse=True)
    if vectors is None:
        return {"results": [h[3] for h in hits[: request.topK]], "method": "lexical"}
    dense = [semantic[i] for i in vectors if i in semantic and vectors[i] >= 0.22]
    if request.mode == "dense":
        return {"results": dense[: request.topK], "method": "dense"}
    lex = [h[3] for h in hits[:40]]
    by_id = {h["evidenceId"]: h for h in lex + dense}
    ids = fuse([h["evidenceId"] for h in lex], [h["evidenceId"] for h in dense])
    if hits and hits[0][0]:
        key = lex[0]["evidenceId"]
        ids.remove(key)
        ids.insert(0, key)
    return {"results": [by_id[k] for k in ids[: request.topK]], "method": "hybrid"}
