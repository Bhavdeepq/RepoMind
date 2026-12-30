"""Transactional public snapshots, scoped to a personal workspace or shared desktop."""

import hashlib
import logging
import os
import time
from collections import Counter
from contextlib import contextmanager
from importlib.metadata import version
from threading import Event
from uuid import UUID

from fastapi import HTTPException
from psycopg.types.json import Jsonb
from sqlalchemy import text

from repomind.ingest.archive import unpack
from repomind.ingest.github import Rejected, Target, fetch
from repomind.parsing.runner import parse_batch
from repomind.storage.db import scope

PIPELINE = "ast-3:" + ",".join(
    version(pkg)
    for pkg in (
        "tree-sitter",
        "tree-sitter-python",
        "tree-sitter-javascript",
        "tree-sitter-typescript",
        "pathspec",
    )
)
ACTIVE = "state in ('queued','fetching','parsing')"
OWNER_SCOPE = "owner_id IS NOT DISTINCT FROM NULLIF(current_setting('app.user_id', true), '')::uuid"
WAKE = Event()


@contextmanager
def local_db(engine, owner=None):
    with engine.begin() as db:
        if owner is None:
            db.execute(text("SET LOCAL app.public_local='on'"))
            db.execute(text("SET LOCAL app.user_id=''"))
        else:
            scope(db, owner)
        yield db


def prune(db, repository):
    # At most two snapshots for each of the three most recently used commits.
    db.execute(
        text(f"""
        WITH ranked AS (
          SELECT id, row_number() OVER (PARTITION BY sha ORDER BY created_at DESC) AS copy,
            max(created_at) OVER (PARTITION BY sha) AS latest
          FROM public_runs WHERE repository=:repo AND state='ready' AND {OWNER_SCOPE}
        ), versions AS (
          SELECT id,copy,dense_rank() OVER (ORDER BY latest DESC) AS rev FROM ranked
        )
        DELETE FROM public_runs WHERE {OWNER_SCOPE} AND id IN (
          SELECT id FROM versions WHERE rev>3 OR copy>2
          UNION ALL
          (SELECT id FROM public_runs WHERE repository=:repo AND {OWNER_SCOPE}
           AND state IN ('failed','cancelled') ORDER BY created_at DESC OFFSET 10)
        )"""),
        {"repo": repository},
    )


def enqueue(engine, target: Target, request_id: UUID, owner=None):
    with local_db(engine, owner) as db:
        db.execute(text("SELECT pg_advisory_xact_lock(72508912)"))
        prune(db, target.repository)
        old = (
            db.execute(
                text(f"SELECT * FROM public_runs WHERE request_id=:key AND {OWNER_SCOPE}"),
                {"key": request_id},
            )
            .mappings()
            .first()
        )
        if old:
            if (old["repository"], old["requested_sha"]) != (target.repository, target.commit):
                raise HTTPException(409, "Idempotency key reused for another request.")
            return old["id"], False
        if db.scalar(
            text(f"SELECT 1 FROM public_runs WHERE repository=:name AND {ACTIVE} AND {OWNER_SCOPE}"),
            {"name": target.repository},
        ):
            raise HTTPException(409, "An import for this repository is already running.")
        if db.scalar(text(f"SELECT count(*) FROM public_runs WHERE {ACTIVE} AND {OWNER_SCOPE}")) >= 2:
            raise HTTPException(429, "Two imports are already running.")
        if (
            owner is not None
            and os.getenv("PUBLIC_HOSTED", "").lower() in ("1", "true", "yes")
            and not db.scalar(
                text(
                    f"SELECT 1 FROM public_runs WHERE repository=:name AND state='ready' AND {OWNER_SCOPE}"
                ),
                {"name": target.repository},
            )
            and db.scalar(
                text(
                    f"SELECT count(DISTINCT repository) FROM public_runs WHERE state='ready' AND {OWNER_SCOPE}"
                )
            )
            >= 8
        ):
            raise HTTPException(
                400, "Workspace limit reached (8 repositories). Delete an old repository first."
            )
        job = db.scalar(
            text("""INSERT INTO public_runs(request_id,repository,requested_sha,pipeline,owner_id)
            VALUES (:key,:name,:sha,:pipeline,:owner) RETURNING id"""),
            {
                "key": request_id,
                "name": target.repository,
                "sha": target.commit,
                "pipeline": PIPELINE,
                "owner": owner,
            },
        )
    WAKE.set()
    return job, True


class Cancelled(Exception):
    pass


def claim(engine, job, owner=None):
    with local_db(engine, owner) as db:
        return db.scalar(
            text("""
            UPDATE public_runs SET
              state=CASE WHEN attempt>=3 THEN 'failed' ELSE 'fetching' END,
              error=CASE WHEN attempt>=3 THEN 'Worker interrupted three times. Retry.' END,
              heartbeat=now(), processed=0,total=0,reused=0,attempt=attempt+1
            WHERE id=:id AND (state='queued' OR
              (state IN ('fetching','parsing') AND heartbeat<now()-interval '2 minutes'))
            RETURNING attempt"""),
            {"id": job},
        )


def update(engine, job, stage, owner, attempt, **values):
    with local_db(engine, owner) as db:
        fields = ", ".join(f"{key}=:{key}" for key in ("state", *values))
        expected = f"{ACTIVE} AND attempt=:attempt"
        if not db.execute(
            text(f"""UPDATE public_runs SET heartbeat=now(), {fields}
                    WHERE id=:id AND {expected}"""),
            {"id": job, "state": stage, "attempt": attempt, **values},
        ).rowcount:
            raise Cancelled


def build(engine, job, target, download=fetch, owner=None):
    attempt = claim(engine, job, owner)
    if not attempt or attempt > 3:
        return
    started = last = time.monotonic()

    def checkpoint():
        nonlocal last
        now = time.monotonic()
        if now - started > 900:
            raise Rejected("Indexing deadline exceeded.")
        if now - last > 5:
            with local_db(engine, owner) as db:
                if not db.scalar(
                    text(
                        f"UPDATE public_runs SET heartbeat=now() WHERE id=:id AND {ACTIVE} AND attempt=:attempt RETURNING 1"
                    ),
                    {"id": job, "attempt": attempt},
                ):
                    raise Cancelled
            last = now

    try:
        snapshot = download(target, checkpoint)
        sources, skipped = unpack(snapshot, checkpoint)
        update(
            engine,
            job,
            "parsing",
            owner,
            attempt,
            total=len(sources),
            sha=snapshot.commit,
            github_id=snapshot.repo_id,
        )
        with local_db(engine, owner) as db:
            previous = db.scalar(
                text("""SELECT id FROM public_runs WHERE state='ready'
                AND github_id=:gh AND repository=:name AND pipeline=:pipeline
                ORDER BY created_at DESC LIMIT 1"""),
                {"gh": snapshot.repo_id, "name": target.repository, "pipeline": PIPELINE},
            )
            prior = {
                row.path: row.digest
                for row in db.execute(
                    text("SELECT path,digest FROM public_sources WHERE run_id=:id"),
                    {"id": previous},
                )
            }

        unchanged = []
        fresh = []
        for path, (language, data) in sources.items():
            digest = hashlib.sha256(data).hexdigest()
            if prior.get(path) == digest:
                unchanged.append(path)
            else:
                fresh.append(
                    {
                        "path": path,
                        "language": language,
                        "source": data.decode("utf8"),
                        "digest": digest,
                        "id": job,
                    }
                )
        for i in range(0, len(fresh), 256):
            checkpoint()
            batch = fresh[i : i + 256]
            results = parse_batch([(r["language"], r["source"]) for r in batch])
            for row, analysis in zip(batch, results, strict=True):
                row["analysis"] = Jsonb(analysis)
            update(
                engine,
                job,
                "parsing",
                owner,
                attempt,
                processed=i + len(batch) + len(unchanged),
                reused=len(unchanged),
            )
        checkpoint()
        # Lock once for final publication. A cancelled build cannot commit files.
        with local_db(engine, owner) as db:
            if not db.scalar(
                text(
                    "SELECT 1 FROM public_runs WHERE id=:id AND state='parsing' AND attempt=:attempt FOR UPDATE"
                ),
                {"id": job, "attempt": attempt},
            ):
                raise Cancelled
            if unchanged:
                db.execute(
                    text("""INSERT INTO public_sources(run_id,path,language,digest,source,analysis)
                    SELECT :id,path,language,digest,source,analysis FROM public_sources
                    WHERE run_id=:prior AND path=ANY(:paths)"""),
                    {"id": job, "prior": previous, "paths": unchanged},
                )
            if fresh:
                db.execute(
                    text("""INSERT INTO public_sources(run_id,path,language,digest,source,analysis)
                    VALUES (:id,:path,:language,:digest,:source,:analysis)"""),
                    fresh,
                )
            counts = (
                db.execute(
                    text("""SELECT count(*) AS files,
                sum(jsonb_array_length(analysis->'symbols')) AS symbols,
                sum(jsonb_array_length(analysis->'chunks')) AS chunks,
                count(*) FILTER(WHERE analysis->>'status'='partial') AS partial
                FROM public_sources WHERE run_id=:id"""),
                    {"id": job},
                )
                .mappings()
                .one()
            )
            if counts["files"] != len(sources):
                raise Rejected("Source manifest mismatch.")
            summary = {
                **counts,
                "skipped": skipped,
                "tree": snapshot.tree_id,
                "verifiedBlobs": len(snapshot.blobs or {}),
                "languages": dict(Counter(lang for lang, _ in sources.values())),
            }
            db.execute(
                text("""UPDATE public_runs SET state='ready',processed=total,reused=:n,
              summary=:summary, heartbeat=now() WHERE id=:id"""),
                {"id": job, "summary": Jsonb(summary), "n": len(unchanged)},
            )
            prune(db, target.repository)
    except Cancelled:
        return
    except Exception as exc:
        logging.error("index_failure job=%s type=%s", job, type(exc).__name__)
        message = (
            str(exc)
            if isinstance(exc, Rejected)
            else "Download or parsing failed. Check access and retry."
        )
        try:
            update(engine, job, "failed", owner, attempt, error=message)
        except Cancelled:
            pass
