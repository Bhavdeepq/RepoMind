"""GitHub App user OAuth. Outbound hosts and routes are server-owned."""

from urllib.parse import urlencode

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field, SecretStr, ValidationError

from repomind.settings import Settings


class Grant(BaseModel):
    access_token: SecretStr
    expires_in: int = Field(default=604800, gt=0)


class Profile(BaseModel):
    id: int = Field(gt=0)
    login: str = Field(min_length=1, max_length=128)


class GitHub:
    def __init__(self, config: Settings, transport=None):
        self.config = config
        self.http = httpx.Client(
            timeout=10, transport=transport, trust_env=False, follow_redirects=False
        )

    def authorize(self, state, challenge):
        return "https://github.com/login/oauth/authorize?" + urlencode(
            {
                "client_id": self.config.github_client_id,
                "redirect_uri": self.config.callback,
                "state": state,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
            }
        )

    def _json(self, method, url, *, token=None, **kwargs):
        headers = {"Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        try:
            response = self.http.request(method, url, headers=headers, **kwargs)
            if response.status_code == 401:
                raise HTTPException(401, "GitHub authorization expired")
            if response.status_code in (403, 404):
                raise HTTPException(404, "Resource unavailable")
            response.raise_for_status()
            data = response.json()
            if not isinstance(data, dict):
                raise ValueError
            return data
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(503, "GitHub unavailable") from exc

    def exchange(self, code, verifier):
        data = self._json(
            "POST",
            "https://github.com/login/oauth/access_token",
            data={
                "client_id": self.config.github_client_id,
                "client_secret": self.config.github_client_secret.get_secret_value(),
                "code": code,
                "code_verifier": verifier,
                "redirect_uri": self.config.callback,
            },
        )
        if not data.get("access_token"):
            raise HTTPException(401, "GitHub authorization failed")
        try:
            grant = Grant.model_validate(data)
            profile = Profile.model_validate(
                self._json(
                    "GET",
                    "https://api.github.com/user",
                    token=grant.access_token.get_secret_value(),
                )
            )
            return grant, profile
        except ValidationError as exc:
            raise HTTPException(503, "Invalid GitHub response") from exc

    def installations(self, token, page):
        data = self._json(
            "GET",
            "https://api.github.com/user/installations",
            token=token,
            params={"page": page, "per_page": 30},
        )
        return {
            "items": [
                {"id": row["id"], "account": row["account"]["login"]}
                for row in data["installations"]
                if not row.get("suspended_at")
                and row.get("permissions", {}).get("contents") in ("read", "write")
            ],
            "nextPage": page + 1 if page * 30 < data["total_count"] else None,
        }

    def repositories(self, token, installation, page):
        data = self._json(
            "GET",
            f"https://api.github.com/user/installations/{installation}/repositories",
            token=token,
            params={"page": page, "per_page": 30},
        )
        return {
            "items": [
                {"id": row["id"], "name": row["full_name"], "private": row["private"]}
                for row in data["repositories"]
                if row.get("permissions", {}).get("pull") is True
            ],
            "nextPage": page + 1 if page * 30 < data["total_count"] else None,
        }
