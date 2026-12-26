"""Run from the verification container against real isolated services."""

import os
from contextlib import closing
from time import sleep
from uuid import uuid4

from neo4j import GraphDatabase
from qdrant_client import QdrantClient, models
from redis import Redis


def check_graph():
    with GraphDatabase.driver(
        os.getenv("NEO4J_URI", "bolt://graph:7687"), auth=("neo4j", os.environ["GRAPH_PASSWORD"])
    ) as graph:
        for attempt in range(30):
            try:
                graph.verify_connectivity()
                break
            except Exception:
                if attempt == 29:
                    raise
                sleep(2)
        with graph.session() as session, session.begin_transaction() as tx:
            found = tx.run(
                "CREATE (a:Probe)-[:LINK]->(b:Probe) WITH a MATCH (a)-[:LINK]->(x) RETURN count(x)"
            ).single()
            assert found[0] == 1
            tx.rollback()


def check_vectors():
    with closing(
        QdrantClient(url=os.getenv("QDRANT_URL", "http://vectors:6333"), timeout=10)
    ) as client:
        name = "probe_" + uuid4().hex
        client.create_collection(
            name, vectors_config=models.VectorParams(size=2, distance=models.Distance.COSINE)
        )
        try:
            client.upsert(
                name,
                points=[
                    models.PointStruct(id=i, vector=[1.0, 0.0], payload={"owner": i})
                    for i in (1, 2)
                ],
                wait=True,
            )
            hits = client.query_points(
                name,
                query=[1.0, 0.0],
                query_filter=models.Filter(
                    must=[models.FieldCondition(key="owner", match=models.MatchValue(value=2))]
                ),
            ).points
            assert [h.id for h in hits] == [2]
        finally:
            client.delete_collection(name)


def check_broker(queue="celery"):
    from repomind.jobs.celery import delivery

    nonce = uuid4().hex
    with Redis.from_url(os.environ["REDIS_BROKER_URL"]) as client:
        delivery.apply_async(args=[nonce], queue=queue)
        assert client.blpop("probe:" + nonce, timeout=15), "No worker receipt"


if __name__ == "__main__":
    assert Redis.from_url(os.environ["REDIS_BROKER_URL"]).ping()
    check_graph()
    check_vectors()
    check_broker()
    print("Redis, Celery, Neo4j and Qdrant OK")
