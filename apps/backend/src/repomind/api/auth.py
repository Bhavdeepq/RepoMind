import secrets
from typing import Literal

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import text

from repomind.security.sessions import (
    box,
    cookie,
    create_session,
    csrf,
    digest,
    encode,
    identity,
    require_csrf,
    set_cookie,
    user_grant,
)
from repomind.storage.db import provision, workspace

router = APIRouter()


@router.get("/auth/github/start", status_code=302)
def start(request: Request, destination: Literal["/", "/dashboard"] = "/dashboard"):
    config = request.app.state.config
    if not config.github_client_id:
        raise HTTPException(503, "GitHub App is not configured")
    state, binding, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    with request.app.state.engine.begin() as db:
        db.execute(text("DELETE FROM auth_limits WHERE reset_at <= now()"))
        hits = db.scalar(
            text("""
            INSERT INTO auth_limits VALUES (:key,1,now()+interval '1 minute')
            ON CONFLICT (bucket) DO UPDATE SET hits=auth_limits.hits+1 RETURNING hits
        """),
            {"key": digest(request.client.host if request.client else "unknown")},
        )
        if hits > config.auth_limit:
            raise HTTPException(429, "Try again later", headers={"Retry-After": "60"})
        db.execute(text("DELETE FROM oauth_states WHERE expires_at <= now()"))
        db.execute(
            text("""
            INSERT INTO oauth_states VALUES
            (:state,:binding,:verifier,:path,now()+interval '10 minutes')
        """),
            {
                "state": digest(state),
                "binding": digest(binding),
                "verifier": box(request).encrypt(verifier.encode()),
                "path": destination,
            },
        )
    response = RedirectResponse(
        request.app.state.github.authorize(state, encode(digest(verifier))), 302
    )
    set_cookie(request, response, "oauth", binding, 600)
    return response


@router.get("/auth/github/callback", status_code=303)
def callback(
    request: Request,
    code: str = Query(min_length=1, max_length=512),
    state: str = Query(min_length=1, max_length=128),
):
    # Commit consumption before the outbound call, even if the exchange fails.
    with request.app.state.engine.begin() as db:
        row = db.execute(
            text("""
            DELETE FROM oauth_states WHERE state_hash=:state AND browser_hash=:binding
            AND expires_at>now() RETURNING verifier_ciphertext,return_path
        """),
            {"state": digest(state), "binding": digest(cookie(request, "oauth"))},
        ).first()
    if not row:
        raise HTTPException(400, "Invalid or expired authorization state")
    try:
        verifier = box(request).decrypt(row.verifier_ciphertext).decode()
    except InvalidToken as exc:
        raise HTTPException(400, "Restart authorization") from exc
    grant, profile = request.app.state.github.exchange(code, verifier)
    ttl = min(grant.expires_in, 604800)
    with request.app.state.engine.begin() as db:
        user = provision(db, profile.id, profile.login)
        token = create_session(request, db, user, grant.access_token.get_secret_value(), ttl)
    response = RedirectResponse(row.return_path, 303)
    set_cookie(request, response, "oauth", "", 0)
    set_cookie(request, response, "session", token, ttl)
    return response


@router.get("/me")
def me(request: Request):
    with request.app.state.engine.begin() as db:
        user = identity(request, db)
        return {
            "id": user["id"],
            "login": user["login"],
            "workspace": workspace(db),
            "csrfToken": csrf(
                request.app.state.config.session_key.get_secret_value(), cookie(request, "session")
            ),
        }


@router.post("/auth/logout", status_code=204)
def logout(request: Request):
    require_csrf(request)
    with request.app.state.engine.begin() as db:
        db.execute(
            text("DELETE FROM sessions WHERE token_hash=:key"),
            {"key": digest(cookie(request, "session"))},
        )
    response = Response(status_code=204)
    set_cookie(request, response, "session", "", 0)
    return response


@router.get("/github/installations")
def installations(request: Request, page: int = Query(1, ge=1, le=1000)):
    return request.app.state.github.installations(user_grant(request), page)


@router.get("/github/installations/{installation_id}/repos")
def repositories(request: Request, installation_id: int, page: int = Query(1, ge=1, le=1000)):
    if installation_id < 1:
        raise HTTPException(422, "Invalid installation")
    return request.app.state.github.repositories(user_grant(request), installation_id, page)
