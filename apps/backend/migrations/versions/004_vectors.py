"""Revision-scoped vectors and local operation metrics."""

from alembic import op

revision = "004_vectors"
down_revision = "003_index_ownership"


def upgrade():
    op.execute("""
    CREATE TABLE source_vectors (
        run_id uuid REFERENCES public_runs ON DELETE CASCADE,
        model text NOT NULL, item_count integer NOT NULL, matrix bytea NOT NULL,
        PRIMARY KEY(run_id,model)
    );
    CREATE TABLE index_usage (
        run_id uuid REFERENCES public_runs ON DELETE CASCADE,
        recorded timestamptz NOT NULL DEFAULT now(),
        task text NOT NULL, route text NOT NULL, elapsed_ms integer NOT NULL,
        input_tokens integer NOT NULL, output_tokens integer NOT NULL
    );
    CREATE INDEX usage_run ON index_usage(run_id,recorded);
    """)
    for table in ("source_vectors", "index_usage"):
        op.execute(f"""ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
          ALTER TABLE {table} FORCE ROW LEVEL SECURITY;
          CREATE POLICY scope ON {table} USING (EXISTS(
             SELECT 1 FROM public_runs r WHERE r.id=run_id AND r.state='ready'));
          GRANT SELECT,INSERT ON {table} TO repomind_app;""")


def downgrade():
    op.execute("DROP TABLE index_usage,source_vectors")
