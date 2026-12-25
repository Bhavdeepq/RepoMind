import os

from celery import Celery

app = Celery("repomind", broker=os.environ["REDIS_BROKER_URL"])
app.conf.update(
    accept_content=["json"],
    task_serializer="json",
    task_ignore_result=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
)
