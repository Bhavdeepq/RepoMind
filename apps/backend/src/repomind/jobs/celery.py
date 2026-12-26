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
