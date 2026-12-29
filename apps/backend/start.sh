#!/usr/bin/env sh
set -eu

if [ -z "${MIGRATION_DATABASE_URL:-}" ] && [ -n "${DATABASE_URL:-}" ]; then
  export MIGRATION_DATABASE_URL="$DATABASE_URL"
fi

alembic upgrade head
exec uvicorn repomind.main:create_app --factory --host 0.0.0.0 --port "${PORT:-7860}" --no-access-log
