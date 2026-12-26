import os

from celery import Celery
from redis import Redis

app = Celery("repomind", broker=os.environ["REDIS_BROKER_URL"])
app.conf.update(
    accept_content=["json"],
    task_serializer="json",
    task_ignore_result=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
)


@app.task(name="repomind.health.delivery")
def delivery(nonce: str):
    from uuid import UUID

    key = f"probe:{UUID(nonce).hex}"
    with Redis.from_url(app.conf.broker_url) as client:
        client.rpush(key, "received")
        client.expire(key, 30)


@app.task(name="repomind.index.pending", acks_late=True, ignore_result=True)
def index_pending():
    """Redis carries a wake-up only. The worker resolves scope from PostgreSQL."""
    from sqlalchemy import create_engine

    from repomind.jobs.indexer import run_one

    engine = create_engine(os.environ["DATABASE_URL"], hide_parameters=True)
    try:
        run_one(engine)
    finally:
        engine.dispose()


if os.environ.get("INDEX_CELERY") == "1":
    app.conf.beat_schedule = {
        "index-pending": {"task": index_pending.name, "schedule": 5.0, "options": {"expires": 10}}
    }
