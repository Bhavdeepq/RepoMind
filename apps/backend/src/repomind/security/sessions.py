import base64
import hashlib
import hmac
import secrets

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request, Response
from sqlalchemy import text

from repomind.storage.db import scope


def digest(value: str) -> bytes:
    return hashlib.sha256(value.encode()).digest()


def encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def csrf(key: str, token: str) -> str:
    return encode(hmac.digest(key.encode(), b"csrf:" + token.encode(), "sha256"))


def cookie_name(request: Request, key: str) -> str:
    return ("__Host-" if request.app.state.config.secure else "") + "rm_" + key


def cookie(request: Request, key: str) -> str:
    return request.cookies.get(cookie_name(request, key), "")


def set_cookie(request: Request, response: Response, key: str, value: str, ttl: int):
    response.set_cookie(
        cookie_name(request, key),
        value,
        max_age=ttl,
        httponly=True,
        secure=request.app.state.config.secure,
        samesite="lax",
        path="/",
    )


def box(request: Request):
    return Fernet(request.app.state.config.session_key.get_secret_value())


def create_session(request: Request, db, user, grant: str, expires: int) -> str:
    token = secrets.token_urlsafe(32)
    db.execute(
        text("DELETE FROM sessions WHERE token_hash=:key OR expires_at<=now()"),
        {"key": digest(cookie(request, "session"))},
    )
    db.execute(
        text("""
        INSERT INTO sessions(token_hash,user_id,grant_ciphertext,expires_at)
        VALUES (:key,:user,:grant,now()+ :ttl * interval '1 second')
    """),
        {
            "key": digest(token),
            "user": user,
            "grant": box(request).encrypt(grant.encode()),
            "ttl": expires,
        },
    )
    return token


def identity(request: Request, db):
    token = cookie(request, "session")
    row = (
        db.execute(
            text("""
        UPDATE sessions s SET last_seen_at=now() FROM users u
        WHERE s.token_hash=:key AND s.user_id=u.id AND s.expires_at>now()
          AND s.last_seen_at>now()-interval '8 hours'
        RETURNING u.id,u.login,s.grant_ciphertext
    """),
            {"key": digest(token)},
        )
        .mappings()
        .one_or_none()
    )
    if not row:
        raise HTTPException(401, "Sign in required")
    scope(db, row["id"])
    return row


def user_grant(request: Request):
    with request.app.state.engine.begin() as db:
        row = identity(request, db)
    try:
        return box(request).decrypt(row["grant_ciphertext"]).decode()
    except InvalidToken as exc:
        raise HTTPException(401, "Sign in again") from exc


def require_csrf(request: Request):
    cfg = request.app.state.config
    expected = csrf(cfg.session_key.get_secret_value(), cookie(request, "session"))
    if request.headers.get("origin") != cfg.app_origin or not secrets.compare_digest(
        request.headers.get("x-csrf-token", "").encode(), expected.encode()
    ):
        raise HTTPException(403, "Invalid request origin or CSRF token")
