"""Opt-in desktop endpoints. No personal workspace or GitHub session is consulted."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request
from sqlalchemy import text

from repomind.ingest.github import Target
from repomind.ingest.index import ACTIVE, build, enqueue, expire, local_db


def desktop(request: Request):
    hosts = {"localhost", "127.0.0.1"}
    if (
        not request.app.state.config.local_public_index
        or not request.client
        or request.client.host not in {"127.0.0.1", "::1"}
        or request.url.hostname not in hosts
    ):
        raise HTTPException(404, "Local public index disabled.")
    if request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
        raise HTTPException(403, "Cross-site request denied.")
    if request.method != "GET" and (
        request.headers.get("origin") not in {f"http://{host}:3000" for host in hosts}
        or request.headers.get("x-repomind-local") != "1"
    ):
        raise HTTPException(403, "Local application origin required.")


router = APIRouter(prefix="/public", dependencies=[Depends(desktop)])


@router.get("/indexes")
def history(request: Request):
    with local_db(request.app.state.engine) as db:
        expire(db)
        return (
            db.execute(
                text("""SELECT id,repository,requested_sha,sha,state,processed,total,
            reused,summary,error,created_at FROM public_runs ORDER BY created_at DESC LIMIT 100""")
            )
            .mappings()
            .all()
        )


@router.post("/indexes", status_code=202)
def submit(
    request: Request,
    target: Target,
    tasks: BackgroundTasks,
    idempotency_key: Annotated[UUID, Header()],
):
    engine = request.app.state.engine
    job, created = enqueue(engine, target, idempotency_key)
    if created:
        tasks.add_task(build, engine, job, target)
    return {"id": job}


@router.post("/indexes/{job}/cancel")
def cancel(request: Request, job: UUID):
    with local_db(request.app.state.engine) as db:
        if not db.execute(
            text(f"UPDATE public_runs SET state='cancelled' WHERE id=:id AND {ACTIVE}"), {"id": job}
        ).rowcount:
            raise HTTPException(409, "Index is no longer running.")
        return {"id": job, "state": "cancelled"}


@router.get("/indexes/{job}/files")
def files(request: Request, job: UUID):
    with local_db(request.app.state.engine) as db:
        results = (
            db.execute(
                text("""SELECT s.id,s.path,s.language,s.analysis->>'status' AS status,
            jsonb_array_length(s.analysis->'symbols') AS symbols
            FROM public_sources s JOIN public_runs r ON r.id=s.run_id
            WHERE r.id=:id AND r.state='ready' ORDER BY s.path"""),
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
    with local_db(request.app.state.engine) as db:
        result = (
            db.execute(
                text("""SELECT s.id,s.path,s.language,s.digest,s.source,s.analysis,r.sha
            FROM public_sources s JOIN public_runs r ON r.id=s.run_id
            WHERE s.id=:file AND r.id=:id AND r.state='ready'"""),
                {"id": job, "file": file_id},
            )
            .mappings()
            .first()
        )
        if not result:
            raise HTTPException(404, "Source unavailable for this commit.")
        return result
