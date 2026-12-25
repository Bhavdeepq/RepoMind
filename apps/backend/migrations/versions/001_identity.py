"""Personal workspaces, one-use OAuth state and revocable sessions."""

from alembic import op

revision = "001_identity"
down_revision = None


def upgrade():
    op.execute("""
    CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      github_user_id bigint NOT NULL UNIQUE CHECK (github_user_id > 0),
      login text NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE workspaces (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid UNIQUE NOT NULL REFERENCES users ON DELETE CASCADE,
      name text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE memberships (
      workspace_id uuid REFERENCES workspaces ON DELETE CASCADE,
      user_id uuid REFERENCES users ON DELETE CASCADE,
      role text NOT NULL CHECK (role = 'owner'),
      PRIMARY KEY (workspace_id, user_id)
    );
    CREATE TABLE oauth_states (
      state_hash bytea PRIMARY KEY,
      browser_hash bytea NOT NULL,
      verifier_ciphertext bytea NOT NULL,
      return_path text NOT NULL,
      expires_at timestamptz NOT NULL
    );
    CREATE INDEX oauth_expiry ON oauth_states(expires_at);
    CREATE TABLE sessions (
      token_hash bytea PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
      grant_ciphertext bytea NOT NULL,
      expires_at timestamptz NOT NULL,
      last_seen_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX session_expiry ON sessions(expires_at);
    CREATE TABLE auth_limits (
      bucket bytea PRIMARY KEY,
      hits integer NOT NULL,
      reset_at timestamptz NOT NULL
    );
    GRANT SELECT, INSERT, UPDATE ON users, workspaces, memberships TO repomind_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON oauth_states, sessions, auth_limits TO repomind_app;
    """)
    for table, column in (("workspaces", "owner_id"), ("memberships", "user_id")):
        predicate = f"{column} = NULLIF(current_setting('app.user_id', true), '')::uuid"
        if table == "memberships":
            predicate += " AND EXISTS (SELECT 1 FROM workspaces WHERE id = workspace_id)"
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY personal ON {table} USING ({predicate}) WITH CHECK ({predicate})"
        )


def downgrade():
    op.execute("DROP TABLE auth_limits, sessions, oauth_states, memberships, workspaces, users")
