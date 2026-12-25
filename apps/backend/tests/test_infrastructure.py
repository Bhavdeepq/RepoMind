"""Portable contract checks. The Compose probe separately exercises live stores."""

from contextlib import closing

from celery import Celery
from celery.contrib.testing.worker import start_worker
from qdrant_client import QdrantClient, models


def test_qdrant_scoped_lookup():
    with closing(QdrantClient(":memory:")) as db:
        db.create_collection(
            "chunks", vectors_config=models.VectorParams(size=2, distance=models.Distance.COSINE)
        )
        db.upsert(
            "chunks",
            points=[
                models.PointStruct(
                    id=n, vector=[1.0, 0.0], payload={"workspace": w, "generation": g}
                )
                for n, w, g in [(1, "a", "head"), (2, "b", "head"), (3, "a", "old")]
            ],
        )
        hits = db.query_points(
            "chunks",
            query=[1.0, 0.0],
            query_filter=models.Filter(
                must=[
                    models.FieldCondition(key="workspace", match=models.MatchValue(value="a")),
                    models.FieldCondition(key="generation", match=models.MatchValue(value="head")),
                ]
            ),
        )
        assert [row.id for row in hits.points] == [1]


def test_json_worker_round_trip():
    app = Celery("contract", broker="memory://", backend="cache+memory://")
    app.conf.update(task_serializer="json", accept_content=["json"])

    @app.task
    def probe(job):
        return job["id"]

    with start_worker(app, pool="solo", perform_ping_check=False):
        assert probe.delay({"id": "probe-job"}).get(timeout=8) == "probe-job"
    app.close()
