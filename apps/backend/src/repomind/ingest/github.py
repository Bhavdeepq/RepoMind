"""Anonymous GitHub downloads. Never accept a remote URL or attach credentials."""

import json
import re
from dataclasses import dataclass
from time import monotonic

import httpx
from pydantic import BaseModel, ConfigDict, Field, field_validator

MIB = 1024 * 1024


class Rejected(ValueError):
    """Safe to display. Never include remote response data in messages."""


class Target(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repository: str = Field(max_length=140)
    commit: str | None = Field(default=None, pattern=r"^[0-9a-f]{40}$")

    @field_validator("repository")
    @classmethod
    def validate_name(cls, value):
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_.-]{1,100}", value):
            raise ValueError("Expected owner/repository")
        name = value.split("/")[1]
        if name in (".", "..") or name.lower().endswith(".git"):
            raise ValueError("Invalid repository")
        return value.lower()


@dataclass(frozen=True)
class Snapshot:
    repo_id: int
    commit: str
    payload: bytes


def fetch(target: Target, checkpoint, transport=None) -> Snapshot:
    start = monotonic()
    repo = target.repository
    api = f"https://api.github.com/repos/{repo}"
    with httpx.Client(
        transport=transport,
        trust_env=False,
        follow_redirects=False,
        timeout=20,
        headers={"User-Agent": "RepoMind-public-index", "Accept-Encoding": "identity"},
    ) as client:

        def read(url, limit):
            result = bytearray()
            with client.stream("GET", url) as response:
                if response.status_code in (403, 429):
                    raise Rejected("GitHub limited anonymous access. Retry later.")
                if response.status_code != 200:
                    raise Rejected(
                        "Public repository or commit unavailable. Check the name and SHA."
                    )
                if response.headers.get("content-encoding", "identity").lower() != "identity":
                    raise Rejected("Unexpected GitHub content encoding.")
                for part in response.iter_bytes(chunk_size=65536):
                    if monotonic() - start > 100 or len(result) + len(part) > limit:
                        raise Rejected("GitHub download exceeded the time or size limit.")
                    result.extend(part)
                    checkpoint()
            return bytes(result)

        metadata = json.loads(read(api, MIB))
        if (
            metadata.get("private") is not False
            or metadata.get("visibility") != "public"
            or metadata.get("full_name", "").lower() != repo
            or type(metadata.get("id")) is not int
        ):
            raise Rejected("Only public GitHub repositories are supported.")
        revision = json.loads(read(api + "/commits/" + (target.commit or "HEAD"), 6 * MIB))["sha"]
        if not re.fullmatch("[0-9a-f]{40}", revision) or (
            target.commit and revision != target.commit
        ):
            raise Rejected("Commit identity mismatch.")
        payload = read(f"https://codeload.github.com/{repo}/tar.gz/{revision}", 32 * MIB)
        return Snapshot(metadata["id"], revision, payload)
