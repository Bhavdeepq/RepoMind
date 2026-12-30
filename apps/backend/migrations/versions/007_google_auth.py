"""Support per-user Google OAuth identity alongside GitHub."""

from alembic import op

revision = "007_google_auth"
down_revision = "006_history"


def upgrade():
    op.execute("""
    ALTER TABLE users
      ALTER COLUMN github_user_id DROP NOT NULL,
      ADD COLUMN IF NOT EXISTS google_sub text UNIQUE;
    """)


def downgrade():
    op.execute("""
    ALTER TABLE users
      DROP COLUMN IF EXISTS google_sub,
      ALTER COLUMN github_user_id SET NOT NULL;
    """)
