"""Postgres is the durable queue. Claims and publication are fenced by attempt."""

import logging
import os
from threading import Event

from sqlalchemy import create_engine, text

from repomind.ingest.github import Target, fetch
from repomind.ingest.index import WAKE, build


def run_one(engine, download=None):
    with engine.begin() as db:
        db.execute(text("SET LOCAL app.poll_index='on'"))
        row = db.execute(
            text("""
            SELECT id, owner_id, repository, requested_sha
            FROM public_runs WHERE state='queued' OR
            (state IN ('fetching','parsing') AND heartbeat<now()-interval '2 minutes')
            ORDER BY created_at LIMIT 1""")
        ).first()
    if row is None:
        return False
    # A conditional UPDATE in build arbitrates competing workers.
    target = Target(repository=row.repository, commit=row.requested_sha)
    build(engine, row.id, target, download or fetch, owner=row.owner_id)
    # Publish lexical search immediately. Dense enrichment is optional and recoverable.
    if os.environ.get("INDEX_VECTORS") == "1":
        from repomind.ingest.index import local_db
        from repomind.retrieval.vector import WEIGHTS, build_vectors

        if WEIGHTS.exists():
            with local_db(engine, row.owner_id) as db:
                if db.scalar(
                    text("SELECT 1 FROM public_runs WHERE id=:id AND state='ready'"), {"id": row.id}
                ):
                    build_vectors(db, row.id)
    return True


def serve(engine, stop):
    while not stop.is_set():
        try:
            if not run_one(engine):
                WAKE.wait(1)
                WAKE.clear()
        except Exception as exc:
            logging.error("worker_poll_failure type=%s", type(exc).__name__)
            stop.wait(3)


if __name__ == "__main__":
    serve(
        create_engine(os.environ["DATABASE_URL"], pool_pre_ping=True, hide_parameters=True), Event()
    )
