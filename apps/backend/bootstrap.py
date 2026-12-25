"""Development only. Provision a non-owner role before running Alembic."""

import os

import psycopg
from psycopg import sql
from sqlalchemy.engine import make_url

if __name__ == "__main__":
    admin = make_url(os.environ["MIGRATION_DATABASE_URL"])
    app = make_url(os.environ["DATABASE_URL"])
    if app.username != "repomind_app" or not app.password:
        raise ValueError("Expected a password for repomind_app")
    if admin.database == "repomind_verify" and admin.host == "127.0.0.1":
        local = admin.set(drivername="postgresql", database="postgres")
        with psycopg.connect(local.render_as_string(hide_password=False), autocommit=True) as db:
            if not db.execute(
                "SELECT 1 FROM pg_database WHERE datname='repomind_verify'"
            ).fetchone():
                db.execute("CREATE DATABASE repomind_verify")
    with psycopg.connect(
        admin.set(drivername="postgresql").render_as_string(hide_password=False)
    ) as db:
        if not db.execute("SELECT 1 FROM pg_roles WHERE rolname='repomind_app'").fetchone():
            db.execute(
                sql.SQL(
                    "CREATE ROLE repomind_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD {}"
                ).format(sql.Literal(app.password))
            )
        db.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
        db.execute("GRANT USAGE ON SCHEMA public TO repomind_app")
