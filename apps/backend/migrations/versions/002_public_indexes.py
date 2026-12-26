"""The local public corpus is isolated from personal workspaces and credentials."""

from alembic import op

revision = "002_public_indexes"
down_revision = "001_identity"


def upgrade():
    op.execute("""
      CREATE TABLE public_runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        request_id uuid NOT NULL UNIQUE,
        repository text NOT NULL,
        requested_sha text,
        github_id bigint,
        sha text,
        pipeline text NOT NULL,
        state text NOT NULL DEFAULT 'queued'
          CHECK (state IN ('queued','fetching','parsing','ready','failed','cancelled')),
        error text,
        total int NOT NULL DEFAULT 0,
        processed int NOT NULL DEFAULT 0,
        reused int NOT NULL DEFAULT 0,
        summary jsonb NOT NULL DEFAULT '{}',
        created_at timestamptz NOT NULL DEFAULT now(),
        heartbeat timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX one_public_build ON public_runs(repository)
        WHERE state IN ('queued','fetching','parsing');
      CREATE INDEX public_history ON public_runs(repository,created_at DESC);
      CREATE TABLE public_sources (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id uuid NOT NULL REFERENCES public_runs ON DELETE CASCADE,
        path text NOT NULL,
        language text NOT NULL,
        digest text NOT NULL,
        source text NOT NULL,
        analysis jsonb NOT NULL,
        UNIQUE(run_id,path)
      );
      GRANT SELECT,INSERT,UPDATE ON public_runs TO repomind_app;
      GRANT SELECT,INSERT ON public_sources TO repomind_app;
    """)
    for table in ("public_runs", "public_sources"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY local_corpus ON {table}
            USING (current_setting('app.public_local',true)='on')""")


def downgrade():
    op.execute("DROP TABLE public_sources, public_runs")
