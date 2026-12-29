import hashlib
import os
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from test_index import API, SHA, bundle, configured

from repomind.ingest.archive import unpack
from repomind.ingest.github import Rejected, Snapshot, Target, manifest
from repomind.ingest.index import Cancelled, build, claim, enqueue, local_db, update
from repomind.jobs.indexer import run_one
from repomind.main import create_app
from repomind.security.sessions import csrf, digest
from repomind.storage.db import provision

WORK = "/api/v1/workspace/indexes"
ORIGIN = "http://localhost:3000"


def test_complete_tree_and_exact_blobs():
    snapshot = bundle({"main.py": b"pass"})
    oid = hashlib.sha1(b"blob 4\0pass", usedforsecurity=False).hexdigest()
    tree = {
        "sha": SHA,
        "truncated": False,
        "tree": [{"path": "main.py", "mode": "100644", "sha": oid, "type": "blob", "size": 4}],
    }
    blobs = manifest(SHA, tree)
    unpack(Snapshot(1, SHA, snapshot.payload, SHA, blobs), lambda: None)
    for malformed in [{}, {"main.py": (SHA, 4)}, {**blobs, "gone.py": (oid, 4)}]:
        with pytest.raises(Rejected):
            unpack(Snapshot(1, SHA, snapshot.payload, SHA, malformed), lambda: None)
    with pytest.raises(Rejected):
        manifest(SHA, {**tree, "truncated": True})


def test_restricted_parser_denies_io():
    limits = Path(__file__).resolve().parents[1] / "src" / "repomind" / "parsing"
    program = """import sys,socket,subprocess
sys.path.insert(0,sys.argv[1])
from limits import isolate
isolate()
for operation in (socket.socket,lambda:open(sys.argv[1]),lambda:subprocess.run([sys.executable,'-V'])):
    try:
        operation()
    except PermissionError:
        continue
    raise AssertionError("operation allowed")
"""
    subprocess.run([sys.executable, "-I", "-B", "-c", program, str(limits)], check=True, timeout=15)


@pytest.fixture()
def desktop():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("Requires isolated PostgreSQL")
    with TestClient(create_app(configured()), base_url=ORIGIN, client=("127.0.0.1", 4000)) as c:
        yield c, c.app.state.engine


def sign_in(client, engine):
    token = uuid4().hex
    with engine.begin() as db:
        owner = provision(db, uuid4().int >> 68, "test")
        db.execute(
            text("""INSERT INTO sessions(token_hash,user_id,grant_ciphertext,expires_at)
            VALUES (:hash,:owner,:grant,now()+interval '10 minutes')"""),
            {"hash": digest(token), "owner": owner, "grant": b"not-a-github-credential"},
        )
    client.cookies.set("rm_session", token)
    headers = {
        "Origin": ORIGIN,
        "X-RepoMind-Local": "1",
        "Idempotency-Key": str(uuid4()),
        "X-CSRF-Token": csrf(client.app.state.config.session_key.get_secret_value(), token),
    }
    return owner, headers


@pytest.mark.integration
def test_workspace_ownership_recovery_and_purge(desktop):
    c, engine = desktop
    assert c.get(WORK).status_code == 401
    owner, h = sign_in(c, engine)
    repo = {"repository": "test/" + uuid4().hex}
    assert c.post(WORK, json=repo, headers={**h, "X-CSRF-Token": "bad"}).status_code == 403
    result = c.post(WORK, json=repo, headers=h)
    assert result.status_code == 202
    job = result.json()["id"]
    assert claim(engine, job, owner) == 1
    assert claim(engine, job, owner) is None
    with local_db(engine, owner) as db:
        db.execute(
            text("UPDATE public_runs SET heartbeat=now()-interval '5 minutes' WHERE id=:id"),
            {"id": job},
        )
    engine.dispose()
    assert run_one(engine, lambda *_: bundle({"a.py": b"def example(): pass"}))
    assert c.get(WORK).json()[0]["state"] == "ready"
    with local_db(engine, owner) as db:
        assert db.scalar(text("SELECT attempt FROM public_runs WHERE id=:id"), {"id": job}) == 2
    with pytest.raises(Cancelled):
        update(engine, job, "failed", owner, 1)
    files = f"{WORK}/{job}/files"
    file_id = c.get(files).json()[0]["id"]
    url = f"{WORK}/{job}/search"
    hit = c.post(url, headers=h, json={"query": "where is example defined"}).json()["results"][0]
    assert hit["file"] == file_id and hit["start"] == 1 and SHA in hit["url"]
    graph = c.get(f"{WORK}/{job}/graph")
    assert graph.status_code == 200
    assert any(node["id"] == file_id for node in graph.json()["nodes"])
    assert c.get(f"{API}/{job}/graph").status_code == 404
    assert c.post(url, headers=h, json={"query": "xxnomatch"}).json()["results"] == []
    ask = f"{WORK}/{job}/ask"
    question = "How often did example run in production last week?"
    for mode in ("lexical", "dense", "hybrid"):
        response = c.post(url, headers=h, json={"query": question, "mode": mode}).json()
        assert response["results"] == [] and response["reason"] == "outside revision"
    assert "cannot establish" in c.post(ask, headers=h, json={"query": question}).text
    assert "declared in a.py" in c.post(ask, headers=h, json={"query": "where is example"}).text
    impact = c.post(ask, headers=h, json={"query": "What imports example?", "mode": "auto"})
    assert "Static import graph" in impact.text and "a.py" in impact.text
    assert "Insufficient" in c.post(ask, headers=h, json={"query": "xxnomatch"}).text
    history = f"{WORK}/{job}/history"
    assert (
        c.post(ask, headers=h, json={"query": "where is example", "save": True}).status_code == 200
    )
    assert c.get(history).json()[0]["question"] == "where is example"
    assert c.get(f"{API}/{job}/files").status_code == 404
    metrics = f"{WORK}/{job}/metrics"
    assert c.get(metrics).json()["requests"] >= 4
    from repomind.retrieval.workflow import review

    assert review(engine, owner, job, "explain", {"results": [hit]})
    assert not review(engine, owner, job, "explain", {"results": [{**hit, "snippet": "forged"}]})
    saved = c.cookies.get("rm_session")
    _, other = sign_in(c, engine)
    assert c.get(metrics).status_code == 404
    assert c.get(history).status_code == 404
    assert c.get(WORK).json() == []
    assert c.post(url, headers=other, json={"query": "example"}).status_code == 404
    assert c.get(files + "/" + file_id).status_code == 404
    assert c.post(ask, headers=other, json={"query": "example"}).status_code == 404
    assert c.delete(f"{WORK}/{job}", headers=other).status_code == 404
    assert c.post(f"{WORK}/{job}/cancel", headers=other).status_code == 409
    c.cookies.set("rm_session", saved)
    assert c.delete(history, headers=h).status_code == 200
    assert c.get(history).json() == []
    assert c.delete(f"{WORK}/{job}", headers=h).status_code == 200
    assert c.get(files).status_code == 404
    assert c.get(WORK).json() == []


@pytest.mark.integration
def test_retention_and_cold_build_equivalence(desktop):
    c, engine = desktop
    target = Target(repository="test/" + uuid4().hex)
    jobs = []
    for ch in "abcd":
        snapshot = bundle(
            {"stable.py": b"def fixed(): pass", "new.ts": f"function {ch}() {{}}".encode()}, ch * 40
        )
        job, _ = enqueue(engine, target, uuid4())
        build(engine, job, target, lambda *_, snap=snapshot: snap)
        jobs.append(job)
    assert c.get(f"{API}/{jobs[0]}/files").status_code == 404
    assert len(c.get(f"{API}/{jobs[1]}/files").json()) == 2
    frame = c.post(
        f"{API}/{jobs[1]}/search",
        headers={"Origin": ORIGIN, "X-RepoMind-Local": "1"},
        json={"query": "stable.py:1 new.ts"},
    )
    assert frame.json()["results"][0]["path"] == "stable.py"
    diff = c.post(
        f"{API}/{jobs[-1]}/ask",
        headers={"Origin": ORIGIN, "X-RepoMind-Local": "1"},
        json={"query": "compare", "mode": "compare", "base": str(jobs[1])},
    )
    assert "new.ts" in diff.text and "stable.py" not in diff.text
    other = Target(repository="cold/" + uuid4().hex)
    cold, _ = enqueue(engine, other, uuid4())
    build(engine, cold, other, lambda *_, snap=snapshot: snap)
    with local_db(engine) as db:

        def rows(job):
            return db.execute(
                text(
                    "SELECT path,digest,analysis FROM public_sources WHERE run_id=:job ORDER BY path"
                ),
                {"job": job},
            ).all()

        assert rows(jobs[-1]) == rows(cold)
        assert len(rows(cold)) == 2
        assert db.scalar(text("SELECT reused FROM public_runs WHERE id=:id"), {"id": jobs[-1]}) == 1
