#!/usr/bin/env sh
set -eu

if [ -z "${MIGRATION_DATABASE_URL:-}" ] && [ -n "${DATABASE_URL:-}" ]; then
  export MIGRATION_DATABASE_URL="$DATABASE_URL"
fi

python -c '
import os, psycopg
from sqlalchemy.engine import make_url
url = make_url(os.environ["MIGRATION_DATABASE_URL"]).set(drivername="postgresql").render_as_string(hide_password=False)
with psycopg.connect(url, autocommit=True) as db:
    if not db.execute("SELECT 1 FROM pg_roles WHERE rolname='\''repomind_app'\''").fetchone():
        db.execute("CREATE ROLE repomind_app NOLOGIN")
'

alembic upgrade head
exec uvicorn repomind.main:create_app --factory --host 0.0.0.0 --port "${PORT:-7860}" --no-access-log
