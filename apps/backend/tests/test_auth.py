import os
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from repomind.main import create_app
from repomind.security.sessions import digest, encode
from repomind.settings import Settings
from repomind.storage.db import provision, scope

API = "/api/v1"
ORIGIN = "https://testserver"
START = API + "/auth/github/start"
CALLBACK = API + "/auth/github/callback"
LOGOUT = API + "/auth/logout"


def config(**overrides):
    return Settings(
        **{
            "database_url": os.getenv("DATABASE_URL", "postgresql+psycopg://localhost/test"),
            "session_key": Fernet.generate_key().decode(),
            "app_origin": ORIGIN,
            "github_client_id": "client",
            "github_client_secret": "test-only",
            **overrides,
        }
    )


def test_public_contract_without_credentials():
    with TestClient(create_app(config(github_client_id="", github_client_secret=""))) as client:
        assert client.get(API + "/health/live").json() == {
            "status": "ok",
            "githubConfigured": False,
        }
        assert client.get(START).status_code == 503
        assert client.get(START + "?destination=https://example.org").status_code == 422
        assert CALLBACK in client.get(API + "/openapi.json").json()["paths"]


@pytest.mark.parametrize("origin", ["http://example.org", "https://host/path", "https://user@site"])
def test_bad_origin(origin):
    with pytest.raises(ValidationError):
        config(app_origin=origin)


@pytest.fixture
def browser():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("Requires migrated disposable PostgreSQL")
    state = {}
    uid = uuid4().int >> 68

    def fake_github(req):
        if req.url.host == "github.com":
            assert req.url.path == "/login/oauth/access_token"
            form = parse_qs(req.content.decode())
            assert encode(digest(form["code_verifier"][0])) == state["challenge"]
            assert form["redirect_uri"] == [ORIGIN + CALLBACK]
            if form["code"] == ["reject"]:
                return httpx.Response(200, json={"error": "bad_verification_code"})
            return httpx.Response(200, json={"access_token": "secret-grant", "expires_in": 3600})
        assert req.url.host == "api.github.com"
        assert req.headers["authorization"] == "Bearer secret-grant"
        if req.url.path == "/user":
            return httpx.Response(200, json={"id": uid, "login": "tester"})
        if req.url.path == "/user/installations":
            return httpx.Response(
                200,
                json={
                    "total_count": 2,
                    "installations": [
                        {
                            "id": 1,
                            "account": {"login": "example"},
                            "permissions": {"contents": "read"},
                        },
                        {"id": 2, "permissions": {}},
                    ],
                },
            )
        if req.url.path == "/user/installations/1/repositories":
            return httpx.Response(
                200,
                json={
                    "total_count": 2,
                    "repositories": [
                        {
                            "id": 7,
                            "full_name": "example/private",
                            "private": True,
                            "permissions": {"pull": True},
                        },
                        {"id": 8, "permissions": {"pull": False}},
                    ],
                },
            )
        return httpx.Response(404, json={"message": "sensitive upstream detail"})

    with TestClient(
        create_app(config(auth_limit=500), httpx.MockTransport(fake_github)),
        base_url=ORIGIN,
        client=(uuid4().hex, 50000),
        follow_redirects=False,
    ) as client:
        yield client, state


def begin(browser):
    client, state = browser
    response = client.get(START)
    assert response.status_code == 302
    url = urlsplit(response.headers["location"])
    assert url.hostname == "github.com"
    args = parse_qs(url.query)
    assert args["code_challenge_method"] == ["S256"]
    assert "scope" not in args and "client_secret" not in args
    state["challenge"] = args["code_challenge"][0]
    return {"state": args["state"][0], "code": "ok"}


@pytest.mark.integration
def test_oauth_state_and_csrf(browser):
    client, _ = browser
    assert client.get("/internal/ready").status_code == 200
    assert client.get(API + "/me").status_code == 401
    params = begin(browser)
    binding = client.cookies.get("__Host-rm_oauth")
    client.cookies.clear()
    assert client.get(CALLBACK, params=params).status_code == 400
    client.cookies.set("__Host-rm_oauth", binding, domain="testserver.local", path="/")
    result = client.get(CALLBACK, params=params)
    assert result.status_code == 303 and result.headers["location"] == "/dashboard"
    assert "HttpOnly" in result.headers["set-cookie"] and "Secure" in result.headers["set-cookie"]
    token = client.cookies.get("__Host-rm_session")
    client.cookies.set("__Host-rm_oauth", binding, domain="testserver.local", path="/")
    assert client.get(CALLBACK, params=params).status_code == 400
    me = client.get(API + "/me")
    assert me.json()["workspace"]["role"] == "owner"
    assert token not in me.text and "secret-grant" not in me.text
    assert "no-store" in me.headers["cache-control"]
    headers = {"X-CSRF-Token": me.json()["csrfToken"]}
    assert client.post(LOGOUT, headers=headers).status_code == 403
    assert client.post(LOGOUT, headers={"origin": ORIGIN}).status_code == 403
    assert client.post(LOGOUT, headers={**headers, "origin": ORIGIN}).status_code == 204
    client.cookies.set("__Host-rm_session", token)
    assert client.get(API + "/me").status_code == 401


@pytest.mark.integration
def test_grant_denial_and_visibility(browser):
    client, _ = browser
    params = begin(browser)
    assert client.get(CALLBACK, params={**params, "code": "reject"}).status_code == 401
    assert client.get(CALLBACK, params=params).status_code == 400
    path = API + "/github/installations"
    assert client.get(path).status_code == 401
    assert client.get(CALLBACK, params=begin(browser)).status_code == 303
    assert client.get(path).json()["items"] == [{"id": 1, "account": "example"}]
    assert client.get(path + "/1/repos").json()["items"] == [
        {"id": 7, "name": "example/private", "private": True}
    ]
    denied = client.get(path + "/2/repos")
    assert denied.status_code == 404 and "sensitive" not in denied.text


@pytest.mark.integration
def test_rotation_and_expiry(browser):
    client, _ = browser
    assert client.get(CALLBACK, params=begin(browser)).status_code == 303
    old = client.cookies["__Host-rm_session"]
    assert client.get(CALLBACK, params=begin(browser)).status_code == 303
    new = client.cookies["__Host-rm_session"]
    assert old != new
    with client.app.state.engine.begin() as db:
        assert not db.scalar(
            text("SELECT 1 FROM sessions WHERE token_hash=:key"), {"key": digest(old)}
        )
        grant = db.scalar(
            text("""UPDATE sessions SET last_seen_at=now()-interval '9 hours'
            WHERE token_hash=:key RETURNING grant_ciphertext"""),
            {"key": digest(new)},
        )
        assert b"secret-grant" not in grant
    assert client.get(API + "/me").status_code == 401


@pytest.mark.integration
def test_rls_same_connection(browser):
    client, _ = browser
    with client.app.state.engine.connect() as db:
        with db.begin():
            alice = provision(db, uuid4().int >> 68, "alice")
            a = db.scalar(text("SELECT id FROM workspaces"))
            bob = provision(db, uuid4().int >> 68, "bob")
            assert alice != bob
            assert db.scalars(text("SELECT owner_id FROM workspaces")).all() == [bob]
            assert db.scalars(text("SELECT user_id FROM memberships")).all() == [bob]
            assert (
                db.execute(text("UPDATE workspaces SET name='x' WHERE id=:id"), {"id": a}).rowcount
                == 0
            )
            with pytest.raises(DBAPIError, match="row-level security"), db.begin_nested():
                db.execute(
                    text("INSERT INTO memberships VALUES (:id,:bob,'owner')"), {"id": a, "bob": bob}
                )
        with db.begin():
            assert db.scalar(text("SELECT count(*) FROM workspaces")) == 0
            scope(db, alice)
            assert db.scalars(text("SELECT id FROM workspaces")).all() == [a]


@pytest.mark.integration
def test_expired_oauth_state(browser):
    client, _ = browser
    params = begin(browser)
    with client.app.state.engine.begin() as db:
        db.execute(
            text("UPDATE oauth_states SET expires_at=now() WHERE state_hash=:id"),
            {"id": digest(params["state"])},
        )
    assert client.get(CALLBACK, params=params).status_code == 400
    assert client.get(API + "/me").status_code == 401


@pytest.mark.integration
def test_throttle(browser):
    client, _ = browser
    client.app.state.config.auth_limit = 1
    begin(browser)
    response = client.get(START)
    assert response.status_code == 429 and response.headers["retry-after"] == "60"
