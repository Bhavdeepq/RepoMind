import hashlib
import io
import os
import tarfile
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text

from repomind.ingest.archive import unpack
from repomind.ingest.github import MIB, Rejected, Snapshot, Target, fetch
from repomind.ingest.index import build, enqueue, local_db
from repomind.main import create_app
from repomind.parsing.runner import parse_batch
from repomind.parsing.structure import analyze
from repomind.settings import Settings

SHA = "a" * 40
API = "/api/v1/public/indexes"


def bundle(files, commit=SHA):
    output = io.BytesIO()
    with tarfile.open(mode="w:gz", fileobj=output, pax_headers={"comment": commit}) as archive:
        for name, data in files.items():
            item = tarfile.TarInfo("demo-" + commit + "/" + name)
            if data is None:
                item.type = tarfile.SYMTYPE
                item.linkname = "../../outside"
                data = b""
            item.size = len(data)
            archive.addfile(item, io.BytesIO(data))
    return Snapshot(1, commit, output.getvalue())


def test_archive_crlf_conversion_must_match_git_blob():
    original = b"print('hello')\n"
    snapshot = bundle({"script.py": original.replace(b"\n", b"\r\n")})
    digest = hashlib.sha1(f"blob {len(original)}\0".encode() + original, usedforsecurity=False)
    blobs = {"script.py": (digest.hexdigest(), len(original))}
    verified = Snapshot(1, SHA, snapshot.payload, SHA, blobs)
    files, _ = unpack(verified, lambda: None)
    assert files["script.py"][1] == original
    with pytest.raises(Rejected):
        unpack(
            Snapshot(1, SHA, snapshot.payload, SHA, {"script.py": ("0" * 40, len(original))}),
            lambda: None,
        )


@pytest.mark.parametrize(
    "bad",
    ["https://github.com/a/b", "../b", "owner/..", "a/repo.git", "a/b?x", "user:a/name", "u/a%2Fb"],
)
def test_public_name_validation(bad):
    with pytest.raises(ValidationError):
        Target(repository=bad)


@pytest.mark.parametrize("status", [200, 302, 404])
def test_never_follow_redirect_or_fetch_private(status):
    def respond(req):
        assert req.url.host == "api.github.com"
        assert "authorization" not in req.headers
        return httpx.Response(
            status, json={"private": True}, headers={"location": "http://example.invalid/"}
        )

    with pytest.raises(Rejected):
        fetch(Target(repository="user/repo"), lambda: None, httpx.MockTransport(respond))


def test_archive_guards():
    snap = bundle(
        {
            "keep.py": b"pass",
            "build/a.py": b"no",
            "x/node_modules/demo.py": b"no",
            ".env": b"secret",
            "key.txt": b"-----BEGIN " + b"PRIVATE KEY-----",
            "link.py": None,
            "bad.py": b"\x00",
            "path/test.py": b"ignore",
            "path/.gitignore": b"test.py",
            "too_big.md": b"x" * (MIB + 1),
            "dense.md": b"#\n" * 30001,
            "min.min.js": b"x",
        }
    )
    files, skipped = unpack(snap, lambda: None)
    assert list(files) == ["keep.py"]
    assert sum(skipped.values()) == 10
    with pytest.raises(Rejected, match="Ignore rules"):
        unpack(bundle({".gitignore": b"x" * (MIB + 1), "app.py": b"pass"}), lambda: None)
    with pytest.raises(Rejected, match="identity"):
        unpack(Snapshot(1, "b" * 40, snap.payload), lambda: None)
    with pytest.raises(Rejected, match="Unsafe"):
        unpack(bundle({"../outside.py": b"pass"}), lambda: None)


def test_unicode_decorators_and_exact_ranges():
    sentinel = Path.cwd() / f"unexpected-{uuid4()}"
    source = f"open({str(sentinel)!r}, 'w')\r\nimport os\r\nclass Café:\r\n    @staticmethod\r\n    def run(): return '✓'\r\n"
    result = parse_batch([("Python", source)])[0]
    assert not sentinel.exists()
    assert result["imports"][0]["line"] == 2
    method = result["symbols"][1]
    assert (method["kind"], method["name"], method["start"], method["end"]) == (
        "method",
        "Café.run",
        4,
        5,
    )
    assert source.encode()[method["startByte"] : method["endByte"]].startswith(b"@staticmethod")
    assert (
        b"".join(source.encode()[s["startByte"] : s["endByte"]] for s in result["chunks"])
        == source.encode()
    )


@pytest.mark.parametrize("language", ["JavaScript", "TypeScript", "JSX", "TSX"])
def test_web_grammars(language):
    source = "import a from 'b';\nexport const inc = (x) => x + 1;\nclass Cart { add(){} }"
    if language in ("JSX", "TSX"):
        source += "\nexport function View(){return <div/>}"
    result = analyze(language, source)
    assert result["status"] == "parsed"
    assert [x["name"] for x in result["symbols"]][:3] == ["inc", "Cart", "Cart.add"]
    assert result["imports"][0]["line"] == 1


def test_chunking_and_syntax_error():
    source = "def big():\n" + "    print('hello')\n" * 400
    result = analyze("Python", source)
    assert 1 < len(result["chunks"]) < 12
    assert result["chunks"][-1]["end"] == 401
    assert analyze("TypeScript", "function x( {")["status"] == "partial"


def configured(local=True):
    return Settings(
        local_public_index=local,
        session_key=Fernet.generate_key().decode(),
        database_url=os.getenv("DATABASE_URL", "postgresql+psycopg://localhost/test"),
    )


def test_api_loopback_only():
    with TestClient(create_app(configured(False))) as client:
        assert client.get(API).status_code == 404
    with TestClient(create_app(configured())) as client:
        assert client.get(API).status_code == 404


@pytest.mark.integration
@pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="requires migrated database")
def test_incremental_and_cancel():
    app = create_app(configured())
    engine = app.state.engine
    target = Target(repository="demo/" + uuid4().hex)
    old = bundle({"stable.py": b"def stable(): pass", "old.ts": b"function old() {}"})
    new = bundle({"stable.py": b"def stable(): pass", "new.ts": b"function added() {}"}, "b" * 40)
    headers = {
        "Origin": "http://localhost:3000",
        "X-RepoMind-Local": "1",
        "Idempotency-Key": str(uuid4()),
    }
    with TestClient(app, base_url="http://localhost:3000", client=("127.0.0.1", 4100)) as client:
        payload = target.model_dump()
        assert (
            client.post(
                API, json=payload, headers={**headers, "Origin": "https://untrusted.invalid"}
            ).status_code
            == 403
        )
        response = client.post(API, json=payload, headers=headers)
        assert response.status_code == 202
        first = response.json()["id"]
        assert client.post(API, json=payload, headers=headers).json()["id"] == first
        assert (
            client.post(API, json={"repository": "demo/other"}, headers=headers).status_code == 409
        )
        assert client.get(f"{API}/{first}/files").status_code == 404
        build(engine, first, target, lambda *_: old)
        old_files = client.get(f"{API}/{first}/files").json()
        assert len(old_files) == 2
        job, _ = enqueue(engine, target, uuid4())
        build(engine, job, target, lambda *_: new)

        def job_row(j):
            return next(x for x in client.get(API).json() if x["id"] == str(j))

        assert job_row(job)["reused"] == 1
        current = client.get(f"{API}/{job}/files").json()
        assert [v["path"] for v in current] == ["new.ts", "stable.py"]
        file_id = old_files[0]["id"]
        assert client.get(f"{API}/{job}/files/{file_id}").status_code == 404
        assert client.get(f"{API}/{first}/files/{file_id}").json()["sha"] == SHA
        failed, _ = enqueue(engine, target, uuid4())
        build(engine, failed, target, lambda *_: Snapshot(1, SHA, b"broken"))
        assert job_row(failed)["state"] == "failed"
        cancelled, _ = enqueue(engine, target, uuid4())

        def cancel(*_):
            assert client.post(f"{API}/{cancelled}/cancel", headers=headers).status_code == 200
            return old

        build(engine, cancelled, target, cancel)
        assert job_row(cancelled)["state"] == "cancelled"
        assert client.get(f"{API}/{job}/files").json() == current
        assert client.get(f"{API}/{cancelled}/files").status_code == 404
        retry, _ = enqueue(engine, target, uuid4())
        build(engine, retry, target, lambda *_: new)
        assert job_row(retry)["state"] == "ready"
        assert job_row(retry)["reused"] == 2
        with engine.begin() as db:
            assert not db.scalar(text("SELECT 1 FROM public_runs"))
        with local_db(engine) as db:
            assert (
                db.scalar(text("SELECT count(*) FROM public_sources WHERE run_id=:id"), {"id": job})
                == 2
            )
