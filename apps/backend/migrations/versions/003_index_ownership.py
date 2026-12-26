"""Personal and shared public indexes with recoverable worker leases."""

from alembic import op

revision = "003_index_ownership"
down_revision = "002_public_indexes"


def upgrade():
    op.execute("""
    ALTER TABLE public_runs
      ADD COLUMN owner_id uuid REFERENCES workspaces(owner_id) ON DELETE CASCADE,
      ADD COLUMN attempt integer NOT NULL DEFAULT 0,
      DROP CONSTRAINT public_runs_request_id_key,
      ADD CONSTRAINT scoped_request UNIQUE NULLS NOT DISTINCT(owner_id, request_id);
    DROP INDEX one_public_build;
    CREATE UNIQUE INDEX one_public_build ON public_runs(owner_id,repository)
      NULLS NOT DISTINCT WHERE state IN ('queued','fetching','parsing');
    CREATE INDEX poll_index ON public_runs(state,heartbeat,created_at)
      WHERE state IN ('queued','fetching','parsing');
    GRANT DELETE ON public_runs TO repomind_app;
    DROP POLICY local_corpus ON public_runs;
    DROP POLICY local_corpus ON public_sources;
    CREATE POLICY access_run ON public_runs USING (
      (owner_id IS NULL AND current_setting('app.public_local',true)='on')
      OR owner_id IN (SELECT user_id FROM memberships)
    );
    CREATE POLICY access_source ON public_sources USING (
      EXISTS (SELECT 1 FROM public_runs r WHERE r.id = run_id)
    );
    CREATE POLICY queue_read ON public_runs FOR SELECT USING (
      current_setting('app.poll_index',true)='on'
      AND state IN ('queued','fetching','parsing')
    );
    """)


def downgrade():
    op.execute("""
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM public_runs WHERE owner_id IS NOT NULL)
      THEN RAISE EXCEPTION 'Remove personal indexes before downgrade'; END IF;
    END $$;
    DROP POLICY access_source ON public_sources;
    DROP POLICY access_run ON public_runs;
    DROP POLICY queue_read ON public_runs;
    REVOKE DELETE ON public_runs FROM repomind_app;
    DROP INDEX poll_index, one_public_build;
    ALTER TABLE public_runs DROP CONSTRAINT scoped_request, DROP COLUMN owner_id,
      DROP COLUMN attempt, ADD CONSTRAINT public_runs_request_id_key UNIQUE(request_id);
    CREATE UNIQUE INDEX one_public_build ON public_runs(repository)
      WHERE state IN ('queued','fetching','parsing');
    """)
    for table in ("public_runs", "public_sources"):
        op.execute(f"""CREATE POLICY local_corpus ON {table}
            USING (current_setting('app.public_local',true)='on')""")
