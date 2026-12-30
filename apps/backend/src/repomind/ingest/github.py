"""Anonymous GitHub downloads. Never accept a remote URL or attach credentials."""

import json
import os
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
    tree_id: str | None = None
    blobs: dict[str, tuple[str, int]] | None = None


def manifest(tree_id, tree):
    if (
        not re.fullmatch("[0-9a-f]{40}", tree_id)
        or tree.get("sha") != tree_id
        or tree.get("truncated") is not False
        or len(tree["tree"]) >= 12000
    ):
        raise Rejected("Git tree incomplete or too large.")
    blobs = {}
    seen = set()
    for entry in tree["tree"]:
        path = entry["path"]
        if path in seen:
            raise Rejected("Duplicate Git tree path.")
        seen.add(path)
        if entry["mode"] in ("040000", "120000", "160000"):
            continue
        if (
            entry["mode"] not in ("100644", "100755")
            or entry["type"] != "blob"
            or not re.fullmatch("[0-9a-f]{40}", entry["sha"])
            or entry["size"] < 0
        ):
            raise Rejected("Unsupported Git tree entry.")
        blobs[path] = (entry["sha"], entry["size"])
    return blobs


def fetch(target: Target, checkpoint, transport=None) -> Snapshot:
    start = monotonic()
    repo = target.repository
    api = f"https://api.github.com/repos/{repo}"
    token = os.getenv("GITHUB_PUBLIC_TOKEN", "").strip()
    with httpx.Client(
        transport=transport,
        http2=transport is None,
        trust_env=False,
        follow_redirects=False,
        timeout=20,
        headers={"User-Agent": "RepoMind-public-index", "Accept-Encoding": "identity"},
    ) as client:

        def read(url, limit):
            result = bytearray()
            req_headers = (
                {"Authorization": f"Bearer {token}"}
                if token and url.startswith("https://api.github.com/")
                else {}
            )
            with client.stream("GET", url, headers=req_headers) as response:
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
        commit = json.loads(read(api + "/commits/" + (target.commit or "HEAD"), 6 * MIB))
        revision = commit["sha"]
        if not re.fullmatch("[0-9a-f]{40}", revision) or (
            target.commit and revision != target.commit
        ):
            raise Rejected("Commit identity mismatch.")
        tree_id = commit["commit"]["tree"]["sha"]
        if not re.fullmatch("[0-9a-f]{40}", tree_id):
            raise Rejected("Invalid Git tree.")
        blobs = manifest(
            tree_id, json.loads(read(api + "/git/trees/" + tree_id + "?recursive=1", 8 * MIB))
        )
        payload = read(f"https://codeload.github.com/{repo}/tar.gz/{revision}", 32 * MIB)
        return Snapshot(metadata["id"], revision, payload, tree_id, blobs)
