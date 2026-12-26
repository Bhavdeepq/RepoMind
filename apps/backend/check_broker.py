"""Single-process worker, real Redis transport. Use only with a dedicated broker."""

import io
import os
import tarfile
from time import monotonic, sleep
from unittest.mock import patch
from uuid import uuid4

from celery.contrib.testing.worker import start_worker
from redis import Redis
from sqlalchemy import create_engine, text

from repomind.ingest.github import Snapshot, Target
from repomind.ingest.index import enqueue, local_db
from repomind.jobs.celery import app, index_pending


def check_index(queue):
    engine = create_engine(os.environ["DATABASE_URL"], hide_parameters=True)
    assert engine.url.database == "repomind_verify"
    target = Target(repository="verify/" + uuid4().hex, commit="a" * 40)
    raw = b"def broker_probe(): pass"
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w:gz", pax_headers={"comment": target.commit}) as tar:
        entry = tarfile.TarInfo("root/main.py")
        entry.size = len(raw)
        tar.addfile(entry, io.BytesIO(raw))
    snapshot = Snapshot(1, target.commit, stream.getvalue())
    job, _ = enqueue(engine, target, uuid4())

    def fixture(request, checkpoint):
        assert request == target
        return snapshot

    with patch("repomind.jobs.indexer.fetch", fixture):
        index_pending.apply_async(queue=queue)
        until = monotonic() + 20
        while monotonic() < until:
            with local_db(engine) as db:
                state = db.scalar(text("SELECT state FROM public_runs WHERE id=:id"), {"id": job})
                if state == "ready":
                    assert (
                        db.scalar(
                            text("SELECT source FROM public_sources WHERE run_id=:id"), {"id": job}
                        )
                        == raw.decode()
                    )
                    print("Redis to Celery to PostgreSQL indexing OK")
                    return
                assert state != "failed"
            sleep(0.2)
    raise TimeoutError("Index task not delivered")


if __name__ == "__main__":
    broker = Redis.from_url(os.environ["REDIS_BROKER_URL"])
    app.conf.broker_connection_timeout = 4
    queue = "verify_" + uuid4().hex
    assert broker.ping()
    with start_worker(app, pool="solo", perform_ping_check=False, queues=[queue]):
        from verify_services import check_broker

        check_broker(queue)
        check_index(queue)
    print("Redis", broker.info()["redis_version"], "Celery task delivery and response OK")
    broker.shutdown(nosave=True)
