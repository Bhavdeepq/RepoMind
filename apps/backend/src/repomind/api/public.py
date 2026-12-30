"""Shared desktop and authenticated personal scopes both ingest public sources only."""

import json
import os
from collections import defaultdict
from threading import Lock
from time import monotonic
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import StreamingResponse
from psycopg.types.json import Jsonb
from sqlalchemy import text

from repomind.ingest.github import Target
from repomind.ingest.index import ACTIVE, OWNER_SCOPE, enqueue, local_db
from repomind.retrieval.assistant import Question, prepare, stream
from repomind.retrieval.imports import Imports, config
from repomind.retrieval.lexical import Search, search
from repomind.retrieval.vector import MODEL
from repomind.retrieval.workflow import plan, review
from repomind.security.sessions import identity, require_csrf
from repomind.storage.db import workspace

_RATE_LOCK = Lock()
_RATE_BUCKETS: dict[tuple[str, str], list[float]] = defaultdict(list)


def _is_hosted() -> bool:
    return os.getenv("PUBLIC_HOSTED", "").lower() in ("1", "true", "yes")


def _client_key(request: Request) -> str:
    if request.state.owner is not None:
        return f"user:{request.state.owner}"
    fwd = request.headers.get("x-forwarded-for", "")
    ip = (fwd.split(",")[-1].strip() if fwd else None) or (
        request.client.host if request.client else "unknown"
    )
    return f"ip:{ip}"


def _rate_limit(request: Request, bucket: str, limit: int, window_s: int) -> None:
    if not _is_hosted():
        return
    identity_key = _client_key(request)
    now = monotonic()
    key = (bucket, identity_key)
    with _RATE_LOCK:
        if len(_RATE_BUCKETS) > 2048:
            stale = [
                k for k, vals in _RATE_BUCKETS.items() if not vals or now - vals[-1] >= 3600
            ]
            for k in stale:
                del _RATE_BUCKETS[k]
        hits = [t for t in _RATE_BUCKETS[key] if now - t < window_s]
        if len(hits) >= limit:
            _RATE_BUCKETS[key] = hits
            raise HTTPException(429, "Rate limit exceeded. Please wait a moment.")
        hits.append(now)
        _RATE_BUCKETS[key] = hits


def _require_mutable(request: Request) -> None:
    if _is_hosted() and request.state.owner is None:
        raise HTTPException(403, "Public deletion is disabled in hosted mode.")


def desktop(request: Request):
    request.state.owner = None
    cfg = request.app.state.config
    if not cfg.local_public_index:
        raise HTTPException(404, "Local public index disabled.")
    hosted = os.getenv("PUBLIC_HOSTED", "").lower() in ("1", "true", "yes")
    hosts = {"localhost", "127.0.0.1"}
    if not hosted and (
        not request.client
        or request.client.host not in {"127.0.0.1", "::1"}
        or request.url.hostname not in hosts
    ):
        raise HTTPException(404, "Local public index disabled.")
    if not hosted and request.headers.get("sec-fetch-site") not in (
        None,
        "same-origin",
        "none",
    ):
        raise HTTPException(403, "Cross-site request denied.")
    allowed_origins = {f"http://{host}:3000" for host in hosts}
    if hosted and cfg.app_origin:
        allowed_origins.add(cfg.app_origin.rstrip("/"))
    if request.method != "GET" and (
        request.headers.get("origin", "").rstrip("/") not in allowed_origins
        or request.headers.get("x-repomind-local") != "1"
    ):
        raise HTTPException(403, "Local application origin required.")


def personal(request: Request):
    desktop(request)
    if request.method != "GET":
        require_csrf(request)
    with request.app.state.engine.begin() as db:
        request.state.owner = identity(request, db)["id"]
        workspace(db)


router = APIRouter()


@router.get("/indexes")
def history(request: Request):
    with local_db(request.app.state.engine, request.state.owner) as db:
        return (
            db.execute(
                text(f"""SELECT id,repository,requested_sha,sha,state,processed,total,
            reused,summary,error,created_at FROM public_runs
            WHERE {OWNER_SCOPE} ORDER BY created_at DESC LIMIT 100""")
            )
            .mappings()
            .all()
        )


@router.post("/indexes", status_code=202)
def submit(
    request: Request,
    target: Target,
    idempotency_key: Annotated[UUID, Header()],
):
    if _is_hosted() and request.state.owner is None:
        raise HTTPException(401, "Sign in with Google to import repositories.")
    _rate_limit(request, "import", 3, 600)
    engine = request.app.state.engine
    job, _ = enqueue(engine, target, idempotency_key, request.state.owner)
    return {"id": job}


@router.post("/indexes/{job}/cancel")
def cancel(request: Request, job: UUID):
    with local_db(request.app.state.engine, request.state.owner) as db:
        if not db.execute(
            text(
                f"UPDATE public_runs SET state='cancelled' WHERE id=:id AND {ACTIVE} AND {OWNER_SCOPE}"
            ),
            {"id": job},
        ).rowcount:
            raise HTTPException(409, "Index is no longer running.")
        return {"id": job, "state": "cancelled"}


@router.delete("/indexes/{job}")
def remove(request: Request, job: UUID):
    _require_mutable(request)
    with local_db(request.app.state.engine, request.state.owner) as db:
        db.execute(text("SELECT pg_advisory_xact_lock(72508912)"))
        row = db.execute(
            text(f"SELECT repository,sha,state FROM public_runs WHERE id=:id AND {OWNER_SCOPE}"),
            {"id": job},
        ).first()
        if not row:
            raise HTTPException(404, "Index unavailable.")
        if db.scalar(
            text(
                f"SELECT 1 FROM public_runs WHERE repository=:repo AND {ACTIVE} AND {OWNER_SCOPE}"
            ),
            {"repo": row.repository},
        ):
            raise HTTPException(409, "Cancel or finish the running import first.")
        # The selector groups all copies of a commit, so remove them together.
        db.execute(
            text(f"""DELETE FROM public_runs WHERE {OWNER_SCOPE} AND (id=:id OR
          (:ready AND repository=:repo AND sha=:sha AND state='ready'))"""),
            {"id": job, "ready": row.state == "ready", "repo": row.repository, "sha": row.sha},
        )
    return {"id": job, "state": "deleted"}


def record(engine, owner, job, task, result, start):
    with local_db(engine, owner) as db:
        db.execute(
            text(f"""INSERT INTO index_usage(run_id,task,route,elapsed_ms,input_tokens,output_tokens)
           SELECT id,:task,:route,:ms,:input,:output FROM public_runs
           WHERE id=:id AND state='ready' AND {OWNER_SCOPE}"""),
            {
                "id": job,
                "task": task,
                "route": result.get("route", result.get("method", "empty")),
                "ms": round((monotonic() - start) * 1000),
                "input": result.get("inputTokens", 0),
                "output": result.get("outputTokens", 0),
            },
        )


@router.get("/indexes/{job}/metrics")
def metrics(request: Request, job: UUID):
    with local_db(request.app.state.engine, request.state.owner) as db:
        if not db.scalar(
            text(f"SELECT 1 FROM public_runs WHERE id=:id AND state='ready' AND {OWNER_SCOPE}"),
            {"id": job},
        ):
            raise HTTPException(404, "Index unavailable.")
        counts = (
            db.execute(
                text("""SELECT count(*) AS requests,
            coalesce(sum(output_tokens),0)::bigint AS generated,
            coalesce(percentile_disc(0.95) within group (order by elapsed_ms),0) AS p95,
            count(*) filter(where route in ('source fallback','backup completion')) AS fallbacks,
            count(*) filter(where route='backup completion') AS backups
            FROM index_usage WHERE run_id=:id"""),
                {"id": job},
            )
            .mappings()
            .one()
        )
        vectors = db.scalar(
            text("SELECT item_count FROM source_vectors WHERE run_id=:id AND model=:model"),
            {"id": job, "model": MODEL},
        )
        return {
            **counts,
            "vectors": vectors or 0,
            "externalSpendUSD": None if counts["backups"] else 0,
        }


@router.post("/indexes/{job}/search")
def retrieve(request: Request, job: UUID, query: Search):
    _rate_limit(request, "search", 30, 60)
    with local_db(request.app.state.engine, request.state.owner) as db:
        start = monotonic()
        result = search(db, job, query)
    record(request.app.state.engine, request.state.owner, job, "search", result, start)
    return result


@router.get("/indexes/{job}/history")
def history_list(request: Request, job: UUID):
    with local_db(request.app.state.engine, request.state.owner) as db:
        if not db.scalar(
            text(f"SELECT 1 FROM public_runs WHERE id=:id AND state='ready' AND {OWNER_SCOPE}"),
            {"id": job},
        ):
            raise HTTPException(404, "Index unavailable.")
        return (
            db.execute(
                text("""SELECT id,question,task,response,created_at FROM chat_history
          WHERE run_id=:id ORDER BY created_at DESC LIMIT 30"""),
                {"id": job},
            )
            .mappings()
            .all()
        )


@router.delete("/indexes/{job}/history")
def history_clear(request: Request, job: UUID):
    _require_mutable(request)
    with local_db(request.app.state.engine, request.state.owner) as db:
        if not db.scalar(
            text(f"SELECT 1 FROM public_runs WHERE id=:id AND state='ready' AND {OWNER_SCOPE}"),
            {"id": job},
        ):
            raise HTTPException(404, "Index unavailable.")
        db.execute(text("DELETE FROM chat_history WHERE run_id=:id"), {"id": job})
    return {"cleared": True}


@router.post("/indexes/{job}/ask")
def ask(request: Request, job: UUID, query: Question):
    _rate_limit(request, "ask-min", 10, 60)
    _rate_limit(request, "ask-hr", 60, 3600)
    start = monotonic()
    engine, owner = request.app.state.engine, request.state.owner
    query.mode = plan(query.query, query.mode)
    data, payload = prepare(engine, owner, job, query)

    def log(result):
        if not review(engine, owner, job, query.mode, result):
            result.clear()
            result.update(
                results=[], route="withheld", draft="Evidence unavailable. Refresh this revision."
            )
        result["task"] = query.mode
        record(engine, owner, job, query.mode, result, start)
        if query.save and result["route"] != "withheld":
            with local_db(engine, owner) as db:
                db.execute(
                    text(f"""INSERT INTO chat_history(run_id,question,task,response)
                  SELECT id,:question,:task,:response FROM public_runs
                  WHERE id=:id AND state='ready' AND {OWNER_SCOPE}"""),
                    {
                        "id": job,
                        "question": query.query,
                        "task": query.mode,
                        "response": Jsonb(json.loads(json.dumps(result, default=str))),
                    },
                )

    return StreamingResponse(stream(data, payload, log), media_type="text/event-stream")


@router.get("/indexes/{job}/graph")
def import_graph(request: Request, job: UUID):
    with local_db(request.app.state.engine, request.state.owner) as db:
        if not db.scalar(
            text(f"SELECT 1 FROM public_runs WHERE id=:id AND state='ready' AND {OWNER_SCOPE}"),
            {"id": job},
        ):
            raise HTTPException(404, "Index unavailable.")
        rows = db.execute(
            text(
                "SELECT id,path,analysis->'imports' AS imports FROM public_sources "
                "WHERE run_id=:id ORDER BY path"
            ),
            {"id": job},
        ).all()
        paths = {row.path for row in rows}
        edges = set()
        resolver = Imports(paths, config(db, job))
        counts = dict.fromkeys(("resolved", "external", "standard", "unresolved"), 0)
        missing = []
        for row in rows:
            for item in row.imports:
                targets, status = resolver.identify(row.path, item["text"])
                counts[status] += 1
                if status == "unresolved" and len(missing) < 100:
                    missing.append({"path": row.path, "line": item["line"]})
                for target in targets:
                    edges.add((row.path, target))
        return {
            "nodes": [{"id": str(row.id), "path": row.path} for row in rows],
            "edges": [{"source": source, "target": target} for source, target in sorted(edges)],
            **counts,
            "missing": missing,
        }


@router.get("/indexes/{job}/files")
def files(request: Request, job: UUID):
    with local_db(request.app.state.engine, request.state.owner) as db:
        results = (
            db.execute(
                text(f"""SELECT s.id,s.path,s.language,s.analysis->>'status' AS status,
            jsonb_array_length(s.analysis->'symbols') AS symbols
            FROM public_sources s JOIN public_runs r ON r.id=s.run_id
            WHERE r.id=:id AND r.state='ready' AND {OWNER_SCOPE.replace("owner_id", "r.owner_id")} ORDER BY s.path"""),
                {"id": job},
            )
            .mappings()
            .all()
        )
        if not results:
            raise HTTPException(404, "No published files.")
        return results


@router.get("/indexes/{job}/files/{file_id}")
def source(request: Request, job: UUID, file_id: UUID):
    with local_db(request.app.state.engine, request.state.owner) as db:
        result = (
            db.execute(
                text(f"""SELECT s.id,s.path,s.language,s.digest,s.source,s.analysis,r.sha
            FROM public_sources s JOIN public_runs r ON r.id=s.run_id
            WHERE s.id=:file AND r.id=:id AND r.state='ready' AND {OWNER_SCOPE.replace("owner_id", "r.owner_id")}"""),
                {"id": job, "file": file_id},
            )
            .mappings()
            .first()
        )
        if not result:
            raise HTTPException(404, "Source unavailable for this commit.")
        return result
