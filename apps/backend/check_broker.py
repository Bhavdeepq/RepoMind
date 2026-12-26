"""Single-process worker, real Redis transport. Use only with a dedicated broker."""

import os
from uuid import uuid4

from celery.contrib.testing.worker import start_worker
from redis import Redis

from repomind.jobs.celery import app

if __name__ == "__main__":
    broker = Redis.from_url(os.environ["REDIS_BROKER_URL"])
    app.conf.broker_connection_timeout = 4
    queue = "verify_" + uuid4().hex
    assert broker.ping()
    with start_worker(app, pool="solo", perform_ping_check=False, queues=[queue]):
        from verify_services import check_broker

        check_broker(queue)
    print("Redis", broker.info()["redis_version"], "Celery task delivery and response OK")
    broker.shutdown(nosave=True)
