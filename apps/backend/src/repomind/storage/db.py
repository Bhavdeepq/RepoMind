from uuid import UUID

from sqlalchemy import Connection, text


def scope(db: Connection, user: UUID):
    db.execute(text("SELECT set_config('app.user_id', :user, true)"), {"user": str(user)})


def workspace(db: Connection):
    return (
        db.execute(
            text("""
        SELECT w.id, w.name, m.role FROM workspaces w
        JOIN memberships m ON m.workspace_id=w.id
        WHERE w.owner_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    """)
        )
        .mappings()
        .one()
    )


def provision(db: Connection, github_id: int, login: str):
    user = db.scalar(
        text("""
        INSERT INTO users(github_user_id,login) VALUES (:id,:login)
        ON CONFLICT(github_user_id) DO UPDATE SET login=excluded.login, updated_at=now()
        RETURNING id
    """),
        {"id": github_id, "login": login},
    )
    scope(db, user)
    wid = db.scalar(
        text("""
        INSERT INTO workspaces(owner_id,name) VALUES (:id,:name)
        ON CONFLICT(owner_id) DO UPDATE SET name=excluded.name RETURNING id
    """),
        {"id": user, "name": f"{login}'s workspace"},
    )
    db.execute(
        text("""
        INSERT INTO memberships VALUES (:wid,:id,'owner') ON CONFLICT DO NOTHING
    """),
        {"id": user, "wid": wid},
    )
    return user


def provision_google(db: Connection, google_sub: str, login: str):
    user = db.scalar(
        text("""
        INSERT INTO users(google_sub,login) VALUES (:sub,:login)
        ON CONFLICT(google_sub) DO UPDATE SET login=excluded.login, updated_at=now()
        RETURNING id
    """),
        {"sub": google_sub, "login": login},
    )
    scope(db, user)
    wid = db.scalar(
        text("""
        INSERT INTO workspaces(owner_id,name) VALUES (:id,:name)
        ON CONFLICT(owner_id) DO UPDATE SET name=excluded.name RETURNING id
    """),
        {"id": user, "name": f"{login}'s workspace"},
    )
    db.execute(
        text("""
        INSERT INTO memberships VALUES (:wid,:id,'owner') ON CONFLICT DO NOTHING
    """),
        {"id": user, "wid": wid},
    )
    return user


def ready(engine) -> bool:
    with engine.connect() as db:
        return bool(
            db.scalar(
                text("""
            SELECT NOT rolsuper AND NOT rolbypassrls
              AND row_security_active('workspaces')
              AND row_security_active('memberships')
              AND has_table_privilege('sessions','SELECT,INSERT,DELETE')
            FROM pg_roles WHERE rolname=current_user
        """)
            )
        )
