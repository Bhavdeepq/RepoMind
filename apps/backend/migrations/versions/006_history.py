"""Revision-scoped durable conversation history."""

from alembic import op

revision = "006_history"
down_revision = "005_graph"


def upgrade():
    op.execute("""
    CREATE TABLE chat_history (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      run_id uuid NOT NULL REFERENCES public_runs ON DELETE CASCADE,
      question text NOT NULL, task text NOT NULL, response jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE chat_history ENABLE ROW LEVEL SECURITY;
    ALTER TABLE chat_history FORCE ROW LEVEL SECURITY;
    CREATE POLICY history_scope ON chat_history USING
      (EXISTS (SELECT 1 FROM public_runs r WHERE r.id=run_id AND r.state='ready'));
    GRANT SELECT,INSERT,DELETE ON chat_history TO repomind_app;
    CREATE INDEX chat_history_run ON chat_history(run_id,created_at DESC);
    """)


def downgrade():
    op.execute("DROP TABLE chat_history")
