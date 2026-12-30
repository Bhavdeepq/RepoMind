import secrets
from typing import Literal
from urllib.parse import urlencode

import httpx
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
)
from repomind.storage.db import provision, provision_google, workspace

router = APIRouter()


def _issue_oauth_state(request: Request, destination: str) -> tuple[str, str, str]:
    config = request.app.state.config
    state, binding, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    fwd = request.headers.get("x-forwarded-for", "")
    ip = (fwd.split(",")[-1].strip() if fwd else None) or (
        request.client.host if request.client else "unknown"
    )
    with request.app.state.engine.begin() as db:
        db.execute(text("DELETE FROM auth_limits WHERE reset_at <= now()"))
        hits = db.scalar(
            text("""
            INSERT INTO auth_limits VALUES (:key,1,now()+interval '1 minute')
            ON CONFLICT (bucket) DO UPDATE SET hits=auth_limits.hits+1 RETURNING hits
        """),
            {"key": digest(ip)},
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
    return state, binding, verifier


def _consume_oauth_state(request: Request, state: str) -> tuple[str, str]:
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
    return verifier, row.return_path


@router.get("/auth/github/start", status_code=302)
def start(request: Request, destination: Literal["/", "/dashboard"] = "/dashboard"):
    config = request.app.state.config
    if not config.github_client_id:
        raise HTTPException(503, "GitHub App is not configured")
    state, binding, verifier = _issue_oauth_state(request, destination)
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
    verifier, return_path = _consume_oauth_state(request, state)
    grant, profile = request.app.state.github.exchange(code, verifier)
    ttl = min(grant.expires_in, 604800)
    with request.app.state.engine.begin() as db:
        user = provision(db, profile.id, profile.login)
        token = create_session(request, db, user, grant.access_token.get_secret_value(), ttl)
    response = RedirectResponse(return_path, 303)
    set_cookie(request, response, "oauth", "", 0)
    set_cookie(request, response, "session", token, ttl)
    return response


@router.get("/auth/google/start", status_code=302)
def google_start(
    request: Request,
    destination: Literal["/", "/workspace", "/ask", "/dashboard"] = "/",
):
    config = request.app.state.config
    if not config.google_client_id:
        raise HTTPException(503, "Google login is not configured")
    state, binding, verifier = _issue_oauth_state(request, destination)
    params = urlencode(
        {
            "client_id": config.google_client_id,
            "redirect_uri": config.google_callback,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "code_challenge": encode(digest(verifier)),
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )
    response = RedirectResponse(
        f"https://accounts.google.com/o/oauth2/v2/auth?{params}", 302
    )
    set_cookie(request, response, "oauth", binding, 600)
    return response


@router.get("/auth/google/callback", status_code=303)
def google_callback(
    request: Request,
    code: str = Query(min_length=1, max_length=512),
    state: str = Query(min_length=1, max_length=128),
):
    config = request.app.state.config
    if not config.google_client_id:
        raise HTTPException(503, "Google login is not configured")
    verifier, return_path = _consume_oauth_state(request, state)
    with httpx.Client(trust_env=False, follow_redirects=False, timeout=10) as client:
        token_res = client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": config.google_client_id,
                "client_secret": config.google_client_secret.get_secret_value(),
                "redirect_uri": config.google_callback,
                "grant_type": "authorization_code",
                "code_verifier": verifier,
            },
        )
        if token_res.status_code != 200:
            raise HTTPException(400, "Google authorization failed")
        access_token = token_res.json().get("access_token")
        if not access_token:
            raise HTTPException(400, "Google authorization incomplete")
        user_res = client.get(
            "https://openidconnect.googleapis.com/v1/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if user_res.status_code != 200:
            raise HTTPException(400, "Could not read Google profile")
        profile = user_res.json()
    sub = str(profile.get("sub", "")).strip()
    login = str(profile.get("email") or profile.get("name") or "").strip()
    if not sub or not login:
        raise HTTPException(400, "Incomplete Google account details")
    ttl = 604800
    with request.app.state.engine.begin() as db:
        user = provision_google(db, sub, login)
        token = create_session(request, db, user, "google-oauth", ttl)
    response = RedirectResponse(return_path, 303)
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
