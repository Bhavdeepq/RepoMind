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

from repomind.ingest.index import OWNER_SCOPE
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


def variants(word):
    # Keep the literal token, including identifiers that happen to end in -s.
    yield word
    for suffix in ("ing", "ed", "es", "s"):
        if word.endswith(suffix) and len(word) >= len(suffix) + 3:
            stem = word[: -len(suffix)]
            yield stem
            if suffix in ("ed", "ing"):
                yield stem + "e"
            if stem.endswith("i"):
                yield stem[:-1] + "y"


def file_weight(path, wants_tests):
    parts = path.casefold().split("/")
    leaf = parts[-1]
    if set(parts) & {"test", "tests", "spec", "__tests__"} or re.search(
        r"(^test_|[._](test|spec)\.)", leaf
    ):
        return 1.15 if wants_tests else 0.38
    if set(parts) & {"docs", "examples", "benchmarks", "dist"} or leaf.endswith(
        (".md", ".rst", ".d.ts", ".d.cts", ".d.mts", ".pyi")
    ):
        return 0.42
    return 1.0


def outside_revision(query):
    """Recognize requests for observations or decisions absent from a static snapshot."""
    q = " ".join(query.casefold().split())
    if re.search(r"\b(source code|implementation|defined|documented|simulate|unit tests?)\b", q):
        return False
    return bool(
        re.search(
            r"\bwill (?:the |our )?(?:(?:next|future) )?(?:users?|developers?|maintainers?|team|customers?|i|we|they) "
            r"(?:decide|choose|install|pick|select|purchase|adopt|release|deploy|prefer|buy)\b",
            q,
        )
        or re.search(
            r"\b(?:did|has|was|were)\b.*\b(?:last|previous|other|another) (?:person|user|customer|operator)\b",
            q,
        )
        or (
            re.search(r"\b(production|live|deployed|real users?)\b", q)
            and re.search(
                r"\b(yesterday|today|currently|right now|last (?:week|hour|month)|past \d+)\b", q
            )
        )
    )


def search(db, job, request):
    run = db.execute(
        text(
            f"SELECT repository,sha FROM public_runs WHERE id=:job AND state='ready' AND {OWNER_SCOPE} FOR SHARE"
        ),
        {"job": job},
    ).first()
    if not run:
        raise HTTPException(404, "No published revision.")
    if outside_revision(request.query):
        return {"results": [], "method": request.mode, "reason": "outside revision"}
    words = set(terms(request.query)) - set(
        "a an is the in where what how do does to of for this are defined "
        "which who why when and or if on with its it by from into then that as be".split()
    )
    # Bare and qualified symbol lookups need literal BM25, even in test files.
    literal = len(request.query.split()) == 1
    if literal:
        words = set(terms(request.query))
    if not words:
        return {"results": []}
    wants_tests = bool(words & {"test", "tests", "assertions", "spec"})
    code = {
        w.casefold()
        for w in re.findall(r"\w+", request.query)
        if "_" in w or re.search(r"[a-z][A-Z]", w)
    }
    forms = {word: set(variants(word)) for word in words}
    expanded = words if literal else set().union(*forms.values())
    qualified = re.findall(r"\w+(?:\.\w+)+", request.query.casefold())
    verbs = {v for w in words if w.endswith(("ed", "ing")) for v in forms[w] if v != w}
    if literal:
        code.clear()
    normalization = 0.75 if literal else 0.35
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
            matches = {w: tokens[w] for w in expanded if w in tokens}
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
            / (tf + 1.2 * (1 - normalization + normalization * size * count / max(length, 1)))
            * (2.5 if w in code else 1 if w in words else 0.75)
            for w, tf in matches.items()
        )
        if not literal:
            score *= file_weight(cite["path"], wants_tests)
            # Reward distinct concepts instead of many repetitions of one term.
            coverage = sum(not group.isdisjoint(matches) for group in forms.values())
            score *= 1 + 0.28 * coverage
            symbol = cite["symbol"].casefold()
            if set(terms(cite["symbol"])) & expanded:
                score *= 1.35
            leaf = cite["symbol"].rsplit(".", 1)[-1]
            if leaf.casefold() in verbs:
                score *= 4
            elif verbs.intersection(terms(leaf)) and len(expanded.intersection(terms(leaf))) > 1:
                score *= 2
            if any(q in cite["snippet"].casefold() for q in qualified):
                score *= 2
            # A single common function name shouldn't outrank the whole question.
            if exact == 1 and symbol not in code and symbol not in qualified:
                score *= 1.35
                exact = 0
        declaration = cite["path"].endswith((".d.ts", ".d.cts", ".d.mts", ".pyi"))
        return exact, cite["path"].casefold() in identifiers, exact and not declaration, score

    if literal:
        hits.sort(key=rank, reverse=True)
    else:
        # Split functions can put a declaration and its implementation on opposite
        # sides of a chunk boundary. Only borrow context from contiguous matches.
        scores = [rank(hit) for hit in hits]
        ranked = []
        for i, hit in enumerate(hits):
            cite = hit[3]
            context = 0
            for j in (i - 1, i + 1):
                if not 0 <= j < len(hits):
                    continue
                neighbor = hits[j][3]
                if neighbor["file"] == cite["file"] and (
                    neighbor["end"] + 1 == cite["start"] or cite["end"] + 1 == neighbor["start"]
                ):
                    context = max(context, scores[j][-1])
            bonus = min(0.45 * context, 0.3 * scores[i][-1])
            ranked.append((hit, (*scores[i][:-1], scores[i][-1] + bonus)))
        hits = [h for h, _ in sorted(ranked, key=lambda pair: pair[1], reverse=True)]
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
