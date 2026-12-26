"""Immutable call graph per published source revision."""

from alembic import op

revision = "005_graph"
down_revision = "004_vectors"


def upgrade():
    op.execute("""
      CREATE TABLE symbol_graph(
        run_id uuid PRIMARY KEY REFERENCES public_runs ON DELETE CASCADE,
        graph jsonb NOT NULL
      );
      ALTER TABLE symbol_graph ENABLE ROW LEVEL SECURITY;
      ALTER TABLE symbol_graph FORCE ROW LEVEL SECURITY;
      CREATE POLICY visible_graph ON symbol_graph USING
       (EXISTS(SELECT 1 FROM public_runs r WHERE r.id=run_id AND r.state='ready'));
      GRANT SELECT,INSERT ON symbol_graph TO repomind_app;
    """)


def downgrade():
    op.execute("DROP TABLE symbol_graph")
